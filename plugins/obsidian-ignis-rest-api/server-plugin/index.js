const path=require('path');
const {loadOrCreateConfig}=require('./lib/config');
const {BrowserRpc}=require('./lib/browser-rpc');
const {ExtensionBridge}=require('./lib/extensions');
const {VaultService}=require('./lib/service');
const {mountRoutes}=require('./lib/routes');
const {AuditLog}=require('./lib/audit');
const {AdminClient}=require('./lib/admin');
require('./lib/operations');
module.exports={
 id:'local-rest-api',name:'Obsidian Ignis REST API with MCP',description:'Community Ignis Server Plugin adaptation of coddingtonbear/obsidian-local-rest-api 5.1, forked with the v1 Operation Catalog (REST + MCP), unified guard pipeline, audit log, and Ignis admin adapter.',version:'1.1.0',obsidianPlugin:path.join(__dirname,'obsidian'),ctx:null,config:null,rpc:null,extensions:null,service:null,mcp:null,audit:null,admin:null,
 async register(ctx){
  this.ctx=ctx;this.config=await loadOrCreateConfig(ctx.dataDir,ctx.log);
  this.rpc=new BrowserRpc(ctx.wss,ctx.log,this.config.bridgeTimeoutMs);
  this.extensions=new ExtensionBridge(ctx.wss,this.rpc,ctx.log);
  this.service=new VaultService(ctx,this.rpc,this.config);
  this.audit=new AuditLog(ctx.dataDir,this.config.audit);
  this.admin=new AdminClient(this);
  this._refreshAt=new Map();
  mountRoutes(ctx.router,this);
  ctx.log('Obsidian Ignis REST API v1.1.0 (v1 Operation Catalog) mounted at /api/ext/local-rest-api');
 },
 async shutdown(){this.mcp=null;this.extensions?.close();this.rpc?.close();this.extensions=null;this.rpc=null;this.service=null;this.audit=null;this.admin=null;this.ctx=null;},
 async onVaultEnabled(vaultId){this.ctx?.log(`Obsidian Ignis REST API enabled for vault: ${vaultId}`);},
 async onVaultDisabled(vaultId){this.ctx?.log(`Obsidian Ignis REST API disabled for vault: ${vaultId}`);},
};
