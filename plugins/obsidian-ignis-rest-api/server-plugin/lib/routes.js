const fs=require('fs');const path=require('path');const crypto=require('crypto');
const {asBuffer,asText}=require('./service');
const {ApiError,sendError:upstreamSendError,apiError,statusError,ERROR_CODES}=require('./errors');
const {makeError,sendApiError,isApiError}=require('./api-error');
const engineLib=require('./policy/engine');
const catalog=require('./operations');
const util=require('./ops/util');
const {isTextPath}=require('./operations/helpers');
const {McpEndpoint}=require('./mcp');
const CONTENT={json:'application/json',markdown:'text/markdown',html:'text/html',note:'application/vnd.olrapi.note+json',map:'application/vnd.olrapi.document-map+json',patch:'application/vnd.olrapi.patch-instruction+json',jsonlogic:'application/vnd.olrapi.jsonlogic+json'};
const BASE='/api/ext/local-rest-api';const CERT='obsidian-local-rest-api.crt';
const MAX_RAW_BODY_BYTES=1024*1024*1024;
function isJsonContentType(ct){return ct==='application/json'||ct.endsWith('+json');}
function rawBody(req,res,next){
  if(!['POST','PUT','PATCH'].includes(String(req.method||'').toUpperCase()))return next();
  if(Buffer.isBuffer(req.body)||typeof req.body==='string'||req.body instanceof Uint8Array)return next();
  const ct=requestContentType(req);
  // Ignis mounts express.json() before server-plugin routers. Preserve an already
  // parsed JSON body, but do not mistake Express's empty-object placeholder for
  // a parsed text/binary body. Non-JSON streams must still be read here.
  // body-parser assigns req.body = {} before it checks Content-Type, so a vendor
  // "+json" media type that express.json() did not parse also leaves an empty
  // placeholder while the request stream is still unread.
  if(isJsonContentType(ct)&&req.body!==undefined){
    const placeholder=!!req.body&&typeof req.body==='object'&&!Array.isArray(req.body)&&!Buffer.isBuffer(req.body)&&!Object.keys(req.body).length;
    if(!placeholder||req.readableEnded)return next();
  }
  const rawLength=req.get?.('Content-Length')??req.headers?.['content-length'];
  const declared=rawLength==null||rawLength===''?null:Number(rawLength);
  if(Number.isFinite(declared)&&declared>MAX_RAW_BODY_BYTES)return res.status(413).json({message:'Request body too large',errorCode:41300});
  if(req.readableEnded){
    if((declared===0||declared===null)&&(req.body===undefined||(req.body&&typeof req.body==='object'&&!Object.keys(req.body).length))){req.body=Buffer.alloc(0);return next();}
    return upstreamSendError(res,apiError(ERROR_CODES.InvalidContentForContentType,'The raw request body was consumed by upstream middleware before the Local REST API route could read it.'));
  }
  const chunks=[];let size=0;let done=false;
  const cleanup=()=>{req.off('data',onData);req.off('end',onEnd);req.off('error',onError);req.off('aborted',onAborted);};
  const finishError=(err)=>{if(done)return;done=true;cleanup();next(err);};
  const onData=(chunk)=>{if(done)return;const b=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);size+=b.length;if(size>MAX_RAW_BODY_BYTES){done=true;cleanup();res.status(413).json({message:'Request body too large',errorCode:41300});req.destroy?.();return;}chunks.push(b);};
  const onEnd=()=>{if(done)return;done=true;cleanup();req.body=Buffer.concat(chunks,size);next();};
  const onError=(err)=>finishError(err);
  const onAborted=()=>finishError(statusError(400,'Request body was aborted before it could be read.'));
  req.on('data',onData);req.on('end',onEnd);req.on('error',onError);req.on('aborted',onAborted);
}
function getRawPath(req,prefix){const raw=String(req.url||'').split('?')[0];let rest=raw.startsWith(prefix)?raw.slice(prefix.length):'';rest=rest.replace(/^\/+|\/+$/g,'');if(!rest)return[];return rest.split('/').map((s)=>{try{return decodeURIComponent(s);}catch{throw statusError(400,`Invalid URL encoding in path segment: ${s}`);}});}
function encodePath(rel){return String(rel).split('/').map(encodeURIComponent).join('/');}
function parseBool(v){return String(v).toLowerCase()==='true';}
function parsePatchVersion(req,{defaultVersion=2}={}){const raw=req.get('Markdown-Patch-Version');if(raw==null||raw==='')return defaultVersion;if(raw!=='1'&&raw!=='2')throw apiError(ERROR_CODES.InvalidPatchVersionHeader);return Number(raw);}
function safeParsePatchVersion(req){try{return parsePatchVersion(req);}catch{return 2;}}
function targetHeaders(req){const type=req.get('Target-Type'),target=req.get('Target');if(!type&&!target)return null;if(!type)throw apiError(ERROR_CODES.MissingTargetTypeHeader);if(!target)throw apiError(ERROR_CODES.MissingTargetHeader);if(!['heading','block','frontmatter'].includes(type))throw apiError(ERROR_CODES.InvalidTargetTypeHeader);return{targetType:type,target};}
function parseHeaderTargetV2(h){if(h.targetType==='heading'){let raw=h.target;try{raw=decodeURIComponent(raw);}catch{}let value;try{value=JSON.parse(raw);}catch{throw apiError(ERROR_CODES.InvalidTargetHeader,'For version 2 a heading Target header must be a percent-encoded JSON array.');}if(!(value===null||(Array.isArray(value)&&value.every((x)=>typeof x==='string'))))throw apiError(ERROR_CODES.InvalidTargetHeader);return{targetType:'heading',target:value};}let value=h.target;try{value=decodeURIComponent(value);}catch{}return{targetType:h.targetType,target:value};}
function parseWithin(req){const raw=req.get('Within');if(raw==null)return undefined;if(!/^-?\d+$/.test(raw))throw apiError(ERROR_CODES.InvalidWithinHeader);return Number(raw);}
function bodyIsJson(req){const ct=requestContentType(req);return ct==='application/json'||ct===CONTENT.patch||ct===CONTENT.jsonlogic||ct.endsWith('+json');}
function jsonBody(req){if(!bodyIsJson(req))return req.body;if(!Buffer.isBuffer(req.body))return req.body;try{return JSON.parse(req.body.toString('utf8'));}catch{throw makeError('INVALID_JSON','Request body is not valid JSON.');}}
function requestContentType(req){return String(req.get('Content-Type')||'').split(';')[0].trim().toLowerCase();}
function serializeBody(req){if(Buffer.isBuffer(req.body))return{encoding:'base64',data:req.body.toString('base64')};return{encoding:'json',data:req.body};}
function rootStatusPayload(plugin,{authenticated=false,enabledVaults,apiExtensions}={}){
  return{status:'OK',service:'Obsidian Ignis REST API',versions:{plugin:plugin.version,api:'5.1-compatible',mcp:'2026-07-28'},authenticated:!!authenticated,authRequired:true,basePath:BASE,...(authenticated?{enabledVaults:enabledVaults||[],apiExtensions:apiExtensions||[]}:{}) ,tls:{managedBy:'Ignis/reverse-proxy',pluginCertificate:false}};
}
function extensionResponse(res,result){if(!result)return false;for(const[k,v]of Object.entries(result.headers||{}))if(v!=null)res.setHeader(k,String(v));res.status(result.statusCode||200);if(result.bodyEncoding==='base64')return res.send(Buffer.from(result.body||'','base64'));if(result.body===undefined||result.body===null)return res.end();if(result.bodyType==='json'||typeof result.body==='object')return res.json(result.body);return res.send(String(result.body));}

async function resolveFileAndTarget(plugin,vaultId,segments,{allowMissingWhole=false}={}){
  const service=plugin.service;
  // POSIX stat() returns ENOTDIR when an ancestor segment is a file ("a.md/heading/Title"),
  // while Windows reports ENOENT. Treat both as "not a path" so URL targets resolve on Linux.
  const pathState=async(rel)=>{try{return await service.pathState(vaultId,rel);}catch(e){if(e&&(e.code==='ENOTDIR'||e.code==='ENOENT'))return null;throw e;}};
  if(!segments.length)return{filePath:'',targetType:null,target:null,targetSegments:null,isDirectory:true};
  const whole=segments.join('/');const wholeStat=await pathState(whole);if(wholeStat){if(wholeStat.isDirectory())return{filePath:whole,targetType:null,target:null,targetSegments:null,isDirectory:true};if(wholeStat.isFile())return{filePath:whole,targetType:null,target:null,targetSegments:null,isDirectory:false};}
  for(let i=segments.length-1;i>=1;i--){const candidate=segments.slice(0,i).join('/');const st=await pathState(candidate);if(!st?.isFile())continue;const rest=segments.slice(i);const type=rest[0];if(!['heading','block','frontmatter'].includes(type)||rest.length<2)return null;const parts=rest.slice(1);return{filePath:candidate,targetType:type,target:type==='heading'?parts:parts.join('/'),targetSegments:parts,isDirectory:false};}
  if(allowMissingWhole)return{filePath:whole,targetType:null,target:null,targetSegments:null,isDirectory:false,missing:true};return null;
}

function safeEqual(a,b){const ba=Buffer.from(String(a),'utf8');const bb=Buffer.from(String(b),'utf8');if(ba.length!==bb.length)return false;return crypto.timingSafeEqual(ba,bb);}

function bodyJsonObject(req){
  if(req.body===undefined||req.body===null)return {};
  if(Buffer.isBuffer(req.body)){const text=req.body.toString('utf8');if(!text.trim())return {};let v;try{v=JSON.parse(text);}catch{throw makeError('INVALID_JSON','Request body is not valid JSON.');}if(!v||typeof v!=='object'||Array.isArray(v))throw makeError('INVALID_JSON','Request body must be a JSON object.');return v;}
  if(typeof req.body==='string'){if(!req.body.trim())return {};let v;try{v=JSON.parse(req.body);}catch{throw makeError('INVALID_JSON','Request body is not valid JSON.');}if(!v||typeof v!=='object'||Array.isArray(v))throw makeError('INVALID_JSON','Request body must be a JSON object.');return v;}
  if(typeof req.body==='object'&&!Array.isArray(req.body))return req.body;
  throw makeError('INVALID_JSON','Request body must be a JSON object.');
}

function isPaginatedResult(v){return util.isPaginated(v);}

function sendRaw(res,result,req){
  const contentType=result.contentType||'application/octet-stream';
  res.status(200);
  res.setHeader('Content-Type',contentType);
  if(result.filename)res.setHeader('Content-Disposition',`attachment; filename="${String(result.filename).replace(/"/g,'')}"`);
  const buffer=Buffer.isBuffer(result.buffer)?result.buffer:Buffer.from(result.buffer===undefined?'':result.buffer);
  res.setHeader('Content-Length',String(buffer.length));
  if(String(req.method||'').toUpperCase()==='HEAD')return res.end();
  return res.send(buffer);
}

function sendRestResult(res,opId,result,req,plugin){
  const method=String(req.method||'GET').toUpperCase();
  if(result&&typeof result==='object'&&result.__markdown!==undefined&&['note.write','note.append','note.patch'].includes(opId)){
    res.status(200).type(CONTENT.markdown);
    if(Array.isArray(result.warnings)&&result.warnings.length)res.setHeader('Markdown-Patch-Warnings',encodeURIComponent(JSON.stringify(result.warnings)));
    return res.send(result.__markdown);
  }
  if(util.isPaginated(result)){
    const p=result.pagination;result=result.value;
    res.setHeader('X-Total-Count',String(p.total));res.setHeader('X-Limit',String(p.limit));res.setHeader('X-Offset',String(p.offset));res.setHeader('X-Has-More',String(p.hasMore));
  }
  if(result&&typeof result==='object'&&result.__ndjson!==undefined){
    const p=result.__pagination||{total:0,limit:0,offset:0,hasMore:false};
    res.setHeader('X-Total-Count',String(p.total));res.setHeader('X-Limit',String(p.limit));res.setHeader('X-Offset',String(p.offset));res.setHeader('X-Has-More',String(p.hasMore));
    res.status(200);res.setHeader('Content-Type','application/x-ndjson');
    return res.send(result.__ndjson?`${result.__ndjson}\n`:'');
  }
  if(util.isRaw(result))return sendRaw(res,result,req);
  switch(opId){
    case'folder.create':
      if(result.created)res.status(201).setHeader('Location',`${BASE}/folders?path=${encodeURIComponent(result.path)}`);
      return res.json(result);
    case'vault.create':
      res.status(201).setHeader('Location',`${BASE}/vaults/${encodeURIComponent(result.id)}`);
      return res.json(result);
    case'base.create':
      res.status(result.created?201:200);return res.json(result);
    case'note.write':
      res.setHeader('Content-Location',`${BASE}/vault/${encodePath(result.path)}`);
      if(result.needsReload)res.setHeader('X-Needs-Reload','true');
      return res.status(204).end();
    case'note.append':
      return res.status(204).end();
    case'file.move':
      res.setHeader('Content-Location',`${BASE}/vault/${encodePath(result.newPath)}`);
      if(result.linksRewritten!==null&&result.linksRewritten!==undefined)res.setHeader('X-Links-Rewritten',String(result.linksRewritten));
      if(Array.isArray(result.warnings)&&result.warnings.length)res.setHeader('X-Link-Warnings',encodeURIComponent(JSON.stringify(result.warnings)));
      if(result.needsReload)res.setHeader('X-Needs-Reload','true');
      return res.status(204).end();
    case'file.copy':
      res.setHeader('Content-Location',`${BASE}/vault/${encodePath(result.newPath)}`);
      if(result.needsReload)res.setHeader('X-Needs-Reload','true');
      return res.status(204).end();
    case'file.delete':
      return res.status(204).end();
    case'ui.open':
      return res.status(204).end();
    case'command.execute':
      res.setHeader('X-Awaiting-User-Interaction',String(!!result.awaitingUserInteraction));
      return res.status(204).end();
    case'note.read':
      if(result&&result.__kind==='target'){
        if(result.kind==='frontmatter')return res.status(200).json(result.value);
        return res.status(200).type(CONTENT.markdown).send(result.content);
      }
      return res.status(200).json(result);
    case'ui.render':
      return res.status(200).type(CONTENT.html).send(result.html);
    case'tag.export':
      if(result.format==='csv'){
        res.setHeader('Content-Type','text/csv; charset=utf-8');
        res.setHeader('Content-Disposition',`attachment; filename="tags-${result.__vault||'vault'}.csv"`);
        return res.status(200).send(result.content);
      }
      return res.status(200).json(result);
    case'trash.export':
      res.setHeader('Content-Disposition',`attachment; filename="trash-${result.vault||'vault'}.json"`);
      return res.status(200).json(result);
    case'base.export':
      if(result.format==='csv'){
        res.setHeader('Content-Type','text/csv; charset=utf-8');
        res.setHeader('Content-Disposition',`attachment; filename="${path.posix.basename(result.path||'base').replace(/\.base$/i,'')}.csv"`);
        return res.status(200).send(result.content);
      }
      if(result.format==='markdown'){
        return res.status(200).type(CONTENT.markdown).send(result.content);
      }
      return res.status(200).json({path:result.path,view:result.view,columns:result.columns,rows:result.rows,total:result.total,truncated:result.truncated});
    default:
      return res.status(200).json(result);
  }
}

function mountRoutes(router,plugin){const{service,config,ctx,extensions}=plugin;
  plugin.resolveVaultId=(req,explicit)=>engineLib.resolveVault(plugin,req,explicit);
  // extension route dispatch: 15s timeout, offline -> 50301, timeout -> 50401
  const callExtension=async(vaultId,routeId,request)=>{
    const rpc=(extensions&&extensions.rpc)||plugin.rpc;
    if(!rpc||(typeof rpc.isOnline==='function'&&!rpc.isOnline(vaultId)))throw makeError('BRIDGE_OFFLINE',undefined,{hint:'Open an Ignis browser tab for this vault'});
    try{return await rpc.call(vaultId,'extension.route',{routeId,request},15000);}catch(e){throw util.mapBridgeError(e);}
  };
  router.use((req,res,next)=>{
    res.setHeader('Access-Control-Allow-Origin',config.corsOrigin||'*');
    res.setHeader('Access-Control-Allow-Headers',`${config.authorizationHeaderName}, Authorization, Content-Type, X-Ignis-Vault, X-Request-Id, MCP-Protocol-Version, Mcp-Session-Id, Markdown-Patch-Version, Operation, Target-Type, Target, Target-Scope, Target-Delimiter, Trim-Target-Whitespace, Create-Target-If-Missing, Reject-If-Content-Preexists, Destination, Allow-Overwrite, Allow-Broken-Links, Within, If-Match`);
    res.setHeader('Access-Control-Allow-Methods','GET, HEAD, PUT, PATCH, POST, DELETE, MOVE, COPY, OPTIONS');
    res.setHeader('Access-Control-Expose-Headers','*');
    const incoming=req.get?.('X-Request-Id');
    const requestId=typeof incoming==='string'&&/^[A-Za-z0-9_-]{8,64}$/.test(incoming)?incoming:crypto.randomUUID();
    req.requestId=requestId;res.setHeader('X-Request-Id',requestId);
    if(req.method==='OPTIONS')return res.status(204).end();
    next();
  });

  const isAuthenticated=(req)=>{const value=req.get(config.authorizationHeaderName)||'';return safeEqual(value,`Bearer ${config.apiKey}`);};
  router.get('/',(req,res)=>{const authenticated=isAuthenticated(req);return res.json(rootStatusPayload(plugin,{authenticated,enabledVaults:authenticated?ctx.getEnabledVaults():undefined,apiExtensions:authenticated?extensions.summary():undefined}));});
  router.get('/openapi.yaml',(req,res)=>res.type('application/yaml').send(fs.readFileSync(path.join(__dirname,'..','docs','openapi.yaml'),'utf8')));
  router.get(`/${CERT}`,(req,res)=>res.status(410).json({message:'Ignis owns the HTTP/TLS listener, so this server-plugin does not generate a local CA certificate. Trust/configure the TLS certificate on your Ignis reverse proxy instead.',errorCode:41000,requestId:req.requestId}));

  // Public extension routes (addPublicRoute) are denied by default (ADR-008).
  router.use(async(req,res,next)=>{try{
    const p=req.path;
    if(['/','/openapi.yaml',`/${CERT}`].includes(p))return next();
    let vaultId;try{vaultId=plugin.resolveVaultId(req);}catch{return next();}
    const found=extensions.findRoute(vaultId,req.method,p,false);
    if(!found)return next();
    if(!config.allowPublicRoutes)return sendApiError(res,makeError('PUBLIC_ROUTE_DISABLED'),req.requestId);
    const result=await engineLib.runExtension(plugin,'extension.route',{transport:'rest',req,res,vaultId,extensionId:found.entry.extensionId,target:found.entry.path,mutating:true,requestId:req.requestId,execute:()=>callExtension(vaultId,found.entry.routeId,{method:req.method,path:p,url:req.originalUrl,headers:req.headers,query:req.query,body:serializeBody(req)})});
    return extensionResponse(res,result);
  }catch(e){return sendApiError(res,e,req.requestId);}});

  router.use((req,res,next)=>{if(['/','/openapi.yaml',`/${CERT}`].includes(req.path))return next();if(isAuthenticated(req))return next();return sendApiError(res,apiError(ERROR_CODES.ApiKeyAuthorizationRequired),req.requestId);});

  plugin.mcp=new McpEndpoint(service,(req,explicit)=>plugin.resolveVaultId(req,explicit),plugin.version,extensions,()=>fs.readFileSync(path.join(__dirname,'..','docs','openapi.yaml'),'utf8'),plugin);
  router.use('/mcp',rawBody,plugin.mcp.middleware());

  function restRoute(opId,parse,{vaultName}={}){
    return async(req,res)=>{
      try{
        const result=await engineLib.runOp(plugin,opId,{transport:'rest',req,res,requestId:req.requestId,vaultName:vaultName?vaultName(req):undefined,parse:(ctxIn)=>parse(req,ctxIn)});
        return sendRestResult(res,opId,result,req,plugin);
      }catch(e){return sendApiError(res,e,req.requestId);}
    };
  }
  const q=req=>req.query||{};
  const headerIfMatch=req=>req.get('If-Match')||undefined;

  // ---- O1 Vault ----
  router.get('/vaults',restRoute('vault.list',()=>({})));
  router.post('/vaults',restRoute('vault.create',req=>{const b=bodyJsonObject(req);return{name:b.name};}));
  router.get('/vaults/:vault',restRoute('vault.info',()=>({}),{vaultName:req=>req.params.vault}));
  router.post('/vaults/:vault/rename',restRoute('vault.rename',req=>{const b=bodyJsonObject(req);return{name:b.name};},{vaultName:req=>req.params.vault}));
  router.delete('/vaults/:vault',restRoute('vault.delete',req=>({confirm:q(req).confirm}),{vaultName:req=>req.params.vault}));
  router.post('/vaults/:vault/refresh',restRoute('vault.refresh',()=>({}),{vaultName:req=>req.params.vault}));
  router.get('/vaults/:vault/export',restRoute('vault.export',()=>({}),{vaultName:req=>req.params.vault}));

  // ---- O2 Folder ----
  router.get('/folders/tree',restRoute('folder.tree',req=>({path:q(req).path, depth:q(req).depth, limit:q(req).limit, offset:q(req).offset})));
  router.get('/folders/stat',restRoute('folder.stat',req=>({path:q(req).path})));
  router.post('/folders',restRoute('folder.create',req=>{const b=bodyJsonObject(req);return{path:b.path};}));
  router.post('/folders/move',restRoute('folder.move',req=>{const b=bodyJsonObject(req);return{path:b.path,destination:b.destination,overwrite:b.overwrite,allowBrokenLinks:b.allowBrokenLinks};}));
  router.post('/folders/copy',restRoute('folder.copy',req=>{const b=bodyJsonObject(req);return{path:b.path,destination:b.destination,overwrite:b.overwrite};}));
  router.delete('/folders',restRoute('folder.delete',req=>({path:q(req).path,recursive:q(req).recursive,permanent:q(req).permanent,confirm:q(req).confirm})));
  router.get('/folders/export',restRoute('folder.export',req=>({path:q(req).path})));

  // ---- Search ----
  router.post(/^\/search\/simple\/?$/,restRoute('search.simple',req=>{
    const values=Array.isArray(q(req).query)?q(req).query:[q(req).query];
    if(values.length!==1||typeof values[0]!=='string')throw apiError(ERROR_CODES.InvalidSearch,"A single '?query=' parameter is required.");
    return{query:values[0],contextLength:q(req).contextLength,pathPrefix:q(req).pathPrefix,limit:q(req).limit,offset:q(req).offset};
  }));
  router.post(/^\/search\/?$/,rawBody,restRoute('search.structured',req=>{
    const ct=requestContentType(req);
    const isJson=typeof req.is==='function'?req.is('application/json'):ct==='application/json';
    if(ct!==CONTENT.jsonlogic&&!isJson)throw apiError(ERROR_CODES.InvalidContentType,`Expected ${CONTENT.jsonlogic}.`);
    const parsed=jsonBody(req);
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw makeError('INVALID_JSON','Request body must be a JSON object.');
    return{query:parsed,pathPrefix:q(req).pathPrefix,limit:q(req).limit,offset:q(req).offset};
  }));
  router.post('/search/files',restRoute('attachment.search',req=>{const b=bodyJsonObject(req);return{query:b.query,pathPrefix:b.pathPrefix,extensions:b.extensions,includeDirectories:b.includeDirectories,limit:b.limit,offset:b.offset};}));

  // ---- O5 Property ----
  router.get('/properties',restRoute('property.list',req=>({path:q(req).path})));
  router.put('/properties',restRoute('property.set',req=>{const b=bodyJsonObject(req);return{path:q(req).path,key:b.key,value:b.value,ifMatch:b.ifMatch!==undefined?b.ifMatch:headerIfMatch(req)};}));
  router.post('/properties',restRoute('property.add',req=>{const b=bodyJsonObject(req);return{path:q(req).path,key:b.key,value:b.value,ifMatch:b.ifMatch!==undefined?b.ifMatch:headerIfMatch(req)};}));
  router.delete('/properties',restRoute('property.delete',req=>({path:q(req).path,key:q(req).key,ifMatch:q(req).ifMatch!==undefined?q(req).ifMatch:headerIfMatch(req)})));
  router.get('/properties/types',restRoute('property.types.get',()=>({})));
  router.put('/properties/types',restRoute('property.types.set',req=>{const b=bodyJsonObject(req);return{types:b.types};}));

  // ---- O6 Tag ----
  router.get('/tags/',restRoute('tag.list',req=>({limit:q(req).limit,offset:q(req).offset})));
  router.post('/tags',restRoute('tag.add',req=>{const b=bodyJsonObject(req);return{path:q(req).path,tags:b.tags,position:b.position};}));
  router.post('/tags/remove',restRoute('tag.remove',req=>{const b=bodyJsonObject(req);return{path:q(req).path,tags:b.tags,position:b.position};}));
  router.get('/tags/export',restRoute('tag.export',req=>({format:q(req).format})));

  // ---- O7 Link / Graph ----
  router.get('/graph/links',restRoute('link.list',req=>({path:q(req).path})));
  router.post('/graph/query',restRoute('graph.query',req=>bodyJsonObject(req)));
  router.get('/graph/broken-links',restRoute('link.broken',req=>({pathPrefix:q(req).pathPrefix,limit:q(req).limit,offset:q(req).offset})));

  // ---- O8 Canvas ----
  router.get('/canvas',restRoute('canvas.read',req=>({path:q(req).path})));
  router.put('/canvas',restRoute('canvas.write',req=>{
    const raw=req.body;
    if(raw&&typeof raw==='object'&&!Buffer.isBuffer(raw)&&!(raw instanceof Uint8Array))return{path:q(req).path,content:raw};
    return{path:q(req).path,body:raw};
  }));
  router.post('/canvas/validate',restRoute('canvas.validate',req=>{const b=bodyJsonObject(req);return{path:b.path,content:b.content};}));

  // ---- O9 Base ----
  router.get('/bases',restRoute('base.list',req=>({limit:q(req).limit,offset:q(req).offset})));
  router.get('/base',restRoute('base.read',req=>({path:q(req).path})));
  router.post('/base/query',restRoute('base.query',req=>{const b=bodyJsonObject(req);return{path:q(req).path,view:b.view,limit:b.limit,offset:b.offset};}));
  router.post('/bases',restRoute('base.create',req=>{const b=bodyJsonObject(req);return{path:b.path,content:b.content,overwrite:b.overwrite};}));
  router.get('/base/export',restRoute('base.export',req=>({path:q(req).path,view:q(req).view,format:q(req).format,limit:q(req).limit,offset:q(req).offset})));
  router.post('/base/validate',restRoute('base.validate',req=>{const b=bodyJsonObject(req);return{path:b.path,content:b.content};}));

  // ---- O10 Dataview ----
  router.get('/dataview',restRoute('dataview.detect',()=>({})));
  router.post('/dataview/query',restRoute('dataview.query',req=>{const b=bodyJsonObject(req);return{query:b.query,format:b.format};}));

  // ---- O11 Plugin ----
  router.get('/plugins',restRoute('plugin.list',req=>({limit:q(req).limit,offset:q(req).offset})));
  router.get('/plugins/config',restRoute('plugin.config.get',req=>({file:q(req).file})));
  router.put('/plugins/config',restRoute('plugin.config.set',req=>{const b=bodyJsonObject(req);return{file:q(req).file,config:b.config,merge:b.merge};}));
  router.get('/plugins/backups',restRoute('plugin.backup.list',req=>({target:q(req).target,limit:q(req).limit,offset:q(req).offset})));
  router.post('/plugins/backups/restore',restRoute('plugin.backup.restore',req=>{const b=bodyJsonObject(req);return{target:b.target,backupId:b.backupId};}));
  router.post('/plugins/:id/enable',restRoute('plugin.enable',req=>({id:req.params.id})));
  router.post('/plugins/:id/disable',restRoute('plugin.disable',req=>({id:req.params.id})));
  router.get('/plugins/:id/settings',restRoute('plugin.settings.get',req=>({id:req.params.id})));
  router.put('/plugins/:id/settings',restRoute('plugin.settings.set',req=>{const b=bodyJsonObject(req);return{id:req.params.id,settings:b.settings,merge:b.merge};}));

  // ---- O12 Command ----
  router.get('/commands/',restRoute('command.list',req=>({limit:q(req).limit,offset:q(req).offset})));
  router.post('/commands/:commandId/',restRoute('command.execute',req=>({commandId:req.params.commandId})));

  // ---- O13 Extension / Capability ----
  router.get('/extensions',restRoute('extension.list',()=>({})));
  router.get('/capabilities',restRoute('capability.list',()=>({})));

  // ---- O14 Ignis Server ----
  router.get('/server/settings',restRoute('server.settings.get',()=>({})));
  router.patch('/server/settings',restRoute('server.settings.update',req=>{const b=bodyJsonObject(req);return{settings:b.settings};}));
  router.get('/server/plugins',restRoute('server.plugins.list',req=>({limit:q(req).limit,offset:q(req).offset})));
  router.post('/server/plugins/:id/enable',restRoute('server.plugins.enable',req=>({id:req.params.id,vault:q(req).vault})));
  router.post('/server/plugins/:id/disable',restRoute('server.plugins.disable',req=>({id:req.params.id,vault:q(req).vault})));

  // ---- O15 Trash ----
  router.get('/trash',restRoute('trash.list',req=>({limit:q(req).limit,offset:q(req).offset})));
  router.get('/trash/find',restRoute('trash.find',req=>({path:q(req).path,limit:q(req).limit,offset:q(req).offset})));
  router.post('/trash/restore',restRoute('trash.restore',req=>{const b=bodyJsonObject(req);return{trashPath:b.trashPath,destination:b.destination,overwrite:b.overwrite};}));
  router.post('/trash/purge',restRoute('trash.purge',req=>{const b=bodyJsonObject(req);return{trashPath:b.trashPath,all:b.all,confirm:b.confirm};}));
  router.get('/trash/export',restRoute('trash.export',req=>({format:q(req).format})));

  // ---- O16 UI ----
  router.get('/ui/active',restRoute('ui.active_file',()=>({})));
  router.post(/^\/open\/(.*)$/,restRoute('ui.open',req=>{const seg=getRawPath(req,'/open');return{path:seg.join('/'),newLeaf:q(req).newLeaf};}));

  // ---- G4 Audit ----
  router.get('/audit',restRoute('audit.read',req=>({op:q(req).op,vault:q(req).vault,phase:q(req).phase,outcome:q(req).outcome,requestId:q(req).requestId,from:q(req).from,to:q(req).to,format:q(req).format,limit:q(req).limit,offset:q(req).offset})));

  // ---- Legacy upstream paths: /vault/* and /active/* — mapped to catalog ops, same gates ----
  async function resolveActiveTarget(vaultId,req){
    let activeInfo;
    try{activeInfo=await util.bridgeCall(plugin,vaultId,'active.getPath',{},plugin.config.bridgeTimeoutMs);}
    catch(e){const mapped=util.mapBridgeError(e);throw mapped.errorCode===40400?makeError('NOT_FOUND','No active file'):mapped;}
    const filePath=activeInfo&&activeInfo.path;
    if(!filePath)throw makeError('NOT_FOUND','No active file');
    const suffix=getRawPath(req,'/active');
    if(!suffix.length)return{path:filePath,filePath,fromActive:true,targetType:null,target:null,targetSegments:null,isDirectory:false};
    const type=suffix[0];
    if(!['heading','block','frontmatter'].includes(type)||suffix.length<2)throw makeError('NOT_FOUND','Invalid active-file target path.');
    const parts=suffix.slice(1);
    return{path:filePath,filePath,fromActive:true,targetType:type,target:type==='heading'?parts:parts.join('/'),targetSegments:parts,isDirectory:false};
  }

  async function handleFilePath(req,res,{active}){
    const requestId=req.requestId;
    try{
      const method=String(req.method||'GET').toUpperCase();
      const vaultId=plugin.resolveVaultId(req);
      const accept=String(req.get('Accept')||'').split(',')[0].trim();
      const isHtml=accept===CONTENT.html;const isMap=accept===CONTENT.map;const isNote=accept===CONTENT.note;
      const legacy={transport:'rest',req,res,requestId,vaultId};
      const segments=active?null:getRawPath(req,'/vault');
      const allowMissing=(method==='PUT'||method==='POST');
      const resolveTarget=async()=>{
        if(active)return resolveActiveTarget(vaultId,req);
        const resolved=await resolveFileAndTarget(plugin,vaultId,segments,{allowMissingWhole:allowMissing});
        if(!resolved)throw makeError('NOT_FOUND','Path or target not found.');
        if(method==='MOVE'||method==='COPY'){
          if(resolved.targetType||resolved.isDirectory)throw apiError(ERROR_CODES.RequestMethodValidOnlyForFiles);
        }
        return{...resolved,path:resolved.filePath};
      };
      if(method==='GET'||method==='HEAD'){
        if(active){
          const opId=isHtml?'ui.render':isMap?'note.document_map':'note.read';
          const result=await engineLib.runOp(plugin,opId,{...legacy,parse:()=>({path:'',__accept:isNote?'note':'raw',__version:safeParsePatchVersion(req),__scope:req.get('Target-Scope')||undefined}),resolveTarget});
          return sendRestResult(res,opId,result,req,plugin);
        }
        const resolved=await resolveFileAndTarget(plugin,vaultId,segments,{allowMissingWhole:false});
        if(!resolved)throw makeError('NOT_FOUND','Path or target not found.');
        let opId;
        if(resolved.isDirectory)opId='folder.list';
        else if(resolved.targetType)opId='note.read';
        else if(isHtml)opId='ui.render';
        else if(isMap)opId='note.document_map';
        else if(isNote)opId='note.read';
        else opId=isTextPath(resolved.filePath)?'note.read':'attachment.read';
        const params={path:resolved.filePath,__accept:isNote?'note':'raw',__version:safeParsePatchVersion(req),__resolved:resolved,__scope:req.get('Target-Scope')||undefined};
        if(opId==='folder.list'){params.limit=q(req).limit;params.offset=q(req).offset;}
        if(opId==='ui.render')params.path=resolved.filePath;
        const result=await engineLib.runOp(plugin,opId,{...legacy,params});
        return sendRestResult(res,opId,result,req,plugin);
      }
      if(method==='PUT'||method==='POST'){
        const opId=method==='PUT'?'note.write':'note.append';
        const parse=()=>{
          const hdr=targetHeaders(req);
          const params={path:active?'':(segments?segments.join('/'):''),body:req.body,__contentType:requestContentType(req),__version:safeParsePatchVersion(req),__scope:req.get('Target-Scope')||'content',__bodyText:asText(req.body)};
          if(hdr)params.__targetHeaders=hdr;
          if(bodyIsJson(req))params.__bodyJson=jsonBody(req);
          return params;
        };
        const result=await engineLib.runOp(plugin,opId,{...legacy,parse,resolveTarget});
        return sendRestResult(res,opId,result,req,plugin);
      }
      if(method==='PATCH'){
        const parse=({resolved})=>{
          if(!resolved||resolved.isDirectory)throw apiError(ERROR_CODES.RequestMethodValidOnlyForFiles);
          const h=targetHeaders(req);const rawVersion=req.get('Markdown-Patch-Version');
          if(h&&!rawVersion)throw apiError(ERROR_CODES.PatchHeaderTargetingRequiresExplicitVersion);
          const version=parsePatchVersion(req);
          if(version===1){
            if(resolved.targetType&&h)throw apiError(ERROR_CODES.ConflictingTargetSpecification);
            res.setHeader('Deprecation','true; sunset-version="6.0"');
            const target=resolved.targetType?{targetType:resolved.targetType,target:resolved.targetType==='heading'?resolved.target.join(req.get('Target-Delimiter')||'::'):resolved.target}:h;
            if(!target)throw apiError(ERROR_CODES.MissingTargetTypeHeader);
            const body=bodyIsJson(req)?jsonBody(req):asText(req.body);
            const ins={targetType:target.targetType,target:target.target,operation:req.get('Operation'),targetScope:req.get('Target-Scope')||'content',targetDelimiter:req.get('Target-Delimiter')||'::',trimTargetWhitespace:parseBool(req.get('Trim-Target-Whitespace')),createTargetIfMissing:parseBool(req.get('Create-Target-If-Missing')),rejectIfContentPreexists:parseBool(req.get('Reject-If-Content-Preexists'))};
            if(!ins.operation)throw apiError(ERROR_CODES.MissingOperation);
            if(ins.operation!=='delete'){if(target.targetType==='frontmatter'&&bodyIsJson(req))ins.value=body;else ins.content=typeof body==='string'?body:JSON.stringify(body);}
            return{path:resolved.filePath,instruction:ins,__version:1};
          }
          if(req.get('Target-Delimiter')||req.get('Trim-Target-Whitespace'))throw apiError(ERROR_CODES.HeaderTargetingRequiresVersion1);
          const parsedBody=bodyIsJson(req)?jsonBody(req):req.body;
          const hasBodyInstruction=parsedBody&&typeof parsedBody==='object'&&!Buffer.isBuffer(parsedBody)&&('targetType'in parsedBody||requestContentType(req)===CONTENT.patch);
          if(hasBodyInstruction&&(resolved.targetType||h))throw apiError(ERROR_CODES.ConflictingTargetSpecification);
          let ins;
          if(hasBodyInstruction)ins={...parsedBody};
          else{
            const target=resolved.targetType?{targetType:resolved.targetType,target:resolved.target}:h?parseHeaderTargetV2(h):null;
            if(!target)throw apiError(ERROR_CODES.InvalidPatchInstruction,'PATCH v2 requires a JSON instruction body or a target supplied by path/headers.');
            const operation=req.get('Operation');if(!operation)throw apiError(ERROR_CODES.MissingOperation);
            ins={...target,operation,scope:req.get('Target-Scope')||'content'};
            const within=parseWithin(req);if(within!==undefined)ins.within=within;
            if(req.get('If-Match'))ins.ifMatch=req.get('If-Match');
            if(req.get('Create-Target-If-Missing')!=null)ins.createTargetIfMissing=parseBool(req.get('Create-Target-If-Missing'));
            if(req.get('Reject-If-Content-Preexists')!=null)ins.rejectIfContentPreexists=parseBool(req.get('Reject-If-Content-Preexists'));
            if(ins.scope==='parent'){const d=req.get('Destination');if(!d)throw apiError(ERROR_CODES.MissingDestinationHeader);try{ins.destination=JSON.parse(decodeURIComponent(d));}catch{throw apiError(ERROR_CODES.InvalidDestinationHeader);}}
            else if(operation!=='delete'){if(target.targetType==='frontmatter'){ins.value=bodyIsJson(req)?jsonBody(req):asText(req.body);}else if(bodyIsJson(req))ins.value=jsonBody(req);else ins.content=asText(req.body);}
          }
          return{path:resolved.filePath,instruction:ins,__version:2};
        };
        const result=await engineLib.runOp(plugin,'note.patch',{...legacy,parse,resolveTarget});
        return sendRestResult(res,'note.patch',result,req,plugin);
      }
      if(method==='DELETE'){
        const parse=()=>({path:'',permanent:q(req).permanent==='true',confirm:q(req).confirm});
        const result=await engineLib.runOp(plugin,'file.delete',{...legacy,parse,resolveTarget});
        return sendRestResult(res,'file.delete',result,req,plugin);
      }
      if(method==='MOVE'||method==='COPY'){
        if(active)throw makeError('METHOD_NOT_ALLOWED','MOVE/COPY are available on /vault paths, not /active.',{details:{reason:'active_move_not_supported'}});
        const opId=method==='MOVE'?'file.move':'file.copy';
        const parse=()=>{
          const dest=req.get('Destination');
          if(!dest)throw apiError(ERROR_CODES.MissingDestinationHeader);
          return{path:'',destination:dest,allowOverwrite:parseBool(req.get('Allow-Overwrite')),allowBrokenLinks:parseBool(req.get('Allow-Broken-Links'))};
        };
        const result=await engineLib.runOp(plugin,opId,{...legacy,parse,resolveTarget});
        return sendRestResult(res,opId,result,req,plugin);
      }
      return res.status(405).end();
    }catch(e){return sendApiError(res,e,requestId);}
  }

  router.all(/^\/vault(?:\/.*)?$/,rawBody,(req,res)=>handleFilePath(req,res,{active:false}));
  router.all(/^\/active(?:\/.*)?$/,rawBody,(req,res)=>handleFilePath(req,res,{active:true}));

  // Authenticated extension routes (E3) — dispatched after catalog routes so built-ins win.
  router.use(async(req,res,next)=>{try{
    const vaultId=plugin.resolveVaultId(req);
    const found=extensions.findRoute(vaultId,req.method,req.path,true);
    if(!found)return next();
    const result=await engineLib.runExtension(plugin,'extension.route',{transport:'rest',req,res,vaultId,extensionId:found.entry.extensionId,target:found.entry.path,mutating:true,requestId:req.requestId,execute:()=>callExtension(vaultId,found.entry.routeId,{method:req.method,path:req.path,url:req.originalUrl,headers:req.headers,query:req.query,body:serializeBody(req)})});
    return extensionResponse(res,result);
  }catch(e){return sendApiError(res,e,req.requestId);}});
  router.use((req,res)=>res.status(404).json({message:'Not Found',errorCode:40400,requestId:req.requestId}));
}
module.exports={mountRoutes,getRawPath,resolveFileAndTarget,parsePatchVersion,targetHeaders,rawBody,isJsonContentType,rootStatusPayload,MAX_RAW_BODY_BYTES,CONTENT,BASE};
