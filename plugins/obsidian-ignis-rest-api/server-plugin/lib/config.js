const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
function configPath(dataDir){return path.join(dataDir,'config.json');}
function envBool(name,fallback=false){const v=process.env[name];if(v==null)return fallback;return /^(1|true|yes|on)$/i.test(v);}
function envJson(name,fallback){
  const raw=process.env[name];if(raw==null||raw==='')return fallback;
  try{return JSON.parse(raw);}catch{return fallback;}
}
function envNum(name,fallback){const raw=process.env[name];if(raw==null||raw==='')return fallback;const n=Number(raw);return Number.isFinite(n)?n:fallback;}
function plainObject(v,fallback){return v&&typeof v==='object'&&!Array.isArray(v)?v:fallback;}
function loadForkConfig(stored){
  const storedPathPolicy=plainObject(stored.pathPolicy,{});
  const storedAudit=plainObject(stored.audit,{});
  const storedAdmin=plainObject(stored.admin,{});
  const envPathPolicy=envJson('IGNIS_LOCAL_REST_API_PATH_POLICY',null);
  const envAudit=envJson('IGNIS_LOCAL_REST_API_AUDIT',null);
  const envAllowlist=envJson('IGNIS_LOCAL_REST_API_COMMAND_ALLOWLIST',null);
  const envAdmin=envJson('IGNIS_LOCAL_REST_API_ADMIN',null);
  const pathPolicy=plainObject(envPathPolicy,storedPathPolicy);
  const audit=plainObject(envAudit,storedAudit);
  const admin=plainObject(envAdmin,storedAdmin);
  const allowlist=Array.isArray(envAllowlist)?envAllowlist:(Array.isArray(stored.commandAllowlist)?stored.commandAllowlist:[]);
  return {
    readOnly:envBool('IGNIS_LOCAL_REST_API_READ_ONLY',stored.readOnly===true),
    pathPolicy:{
      allow:Array.isArray(pathPolicy.allow)?pathPolicy.allow.filter((x)=>typeof x==='string'):[],
      deny:Array.isArray(pathPolicy.deny)?pathPolicy.deny.filter((x)=>typeof x==='string'):[],
    },
    allowVaultDelete:envBool('IGNIS_LOCAL_REST_API_ALLOW_VAULT_DELETE',stored.allowVaultDelete===true),
    confirmDestructive:stored.confirmDestructive===false?false:true,
    allowPublicRoutes:envBool('IGNIS_LOCAL_REST_API_ALLOW_PUBLIC_ROUTES',stored.allowPublicRoutes===true),
    admin:{
      enabled:envBool('IGNIS_LOCAL_REST_API_ADMIN_ENABLED',admin.enabled===false?false:true),
    },
    commandAllowlist:allowlist.filter((x)=>typeof x==='string'),
    audit:{
      enabled:audit.enabled===false?false:true,
      reads:audit.reads===true,
      maxBytes:Number.isFinite(Number(audit.maxBytes))&&Number(audit.maxBytes)>0?Number(audit.maxBytes):10485760,
      maxFiles:Number.isFinite(Number(audit.maxFiles))&&Number(audit.maxFiles)>=1?Number(audit.maxFiles):10,
      failClosed:audit.failClosed===false?false:true,
    },
  };
}
async function loadOrCreateConfig(dataDir,log=()=>{}){
  await fs.promises.mkdir(dataDir,{recursive:true});const file=configPath(dataDir);let stored={};try{stored=JSON.parse(await fs.promises.readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT')log(`Could not read config: ${e.message}`);}
  const envKey=process.env.IGNIS_LOCAL_REST_API_KEY?.trim();const generated=!envKey&&!stored.apiKey;const cfg={
    apiKey:envKey||stored.apiKey||crypto.randomBytes(32).toString('hex'),
    authorizationHeaderName:process.env.IGNIS_LOCAL_REST_API_AUTH_HEADER||stored.authorizationHeaderName||'Authorization',
    defaultVault:process.env.IGNIS_LOCAL_REST_API_DEFAULT_VAULT||stored.defaultVault||null,
    corsOrigin:process.env.IGNIS_LOCAL_REST_API_CORS_ORIGIN||stored.corsOrigin||'*',
    verbose:envBool('IGNIS_LOCAL_REST_API_VERBOSE',!!stored.verbose),
    bridgeTimeoutMs:Number(process.env.IGNIS_LOCAL_REST_API_BRIDGE_TIMEOUT_MS||stored.bridgeTimeoutMs||5000),
    generatedAt:stored.generatedAt||new Date().toISOString(),
    ...loadForkConfig(stored),
  };
  const persisted={...cfg,apiKey:envKey?null:cfg.apiKey};await fs.promises.writeFile(file,JSON.stringify(persisted,null,2)+'\n',{mode:0o600});await fs.promises.chmod(file,0o600);
  if(generated){log('Generated a REST/MCP API key and stored it in the plugin config file. The secret is not written to logs.');log(`Config: ${file}`);}else if(envKey)log('Using API key from IGNIS_LOCAL_REST_API_KEY.');return cfg;
}
module.exports={loadOrCreateConfig,configPath,loadForkConfig};
