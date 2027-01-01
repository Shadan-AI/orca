import { join } from 'node:path'
import { worldTool } from '../bots/managed/world-tool'
import type { GatewayAgent } from '../bots/managed/model-gateway'

export const terminalMcpFile = 'terminal-scp.cjs'

export function terminalMcpArgs(profile: string, agent: GatewayAgent) {
  const server = { command: process.execPath, args: [join(profile, terminalMcpFile)] }
  if (agent === 'claude') {
    return [`--mcp-config=${JSON.stringify({ mcpServers: { thinkgs_scp: server } })}`]
  }
  return Object.entries({ ...server, env_vars: ['ORCA_SCP_SESSION'] }).flatMap(([key, value]) => [
    '-c',
    `mcp_servers.thinkgs_scp.${key}=${JSON.stringify(value)}`
  ])
}

export const terminalMcp = String.raw`
const tool=${JSON.stringify(worldTool)}
const session=process.env.ORCA_SCP_SESSION
function invoke(input){
  return new Promise((resolve,reject)=>{
    if (!session || input.name!==tool.name) return reject(Error('SCP_FORBIDDEN'))
    const {pipe,token}=JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname,'terminal-gateway.json'),'utf8'))
    const socket=require('node:net').connect(pipe)
    let body=''
    socket.on('error',reject)
    socket.setTimeout(45000,()=>socket.destroy(Error('timeout')))
    socket.setEncoding('utf8')
    socket.on('data',chunk=>{ body+=chunk; if(body.length>2*1024*1024) socket.destroy(Error('size')) })
    socket.on('end',()=>{
      try {
        const data=JSON.parse(body)
        if(data.error)return reject(Error(data.error))
        resolve(data.result)
      } catch { reject(Error('SCP_EXPIRED')) }
    })
    socket.write(JSON.stringify({token,session,action:'read',args:input.arguments})+'\n')
  })
}
const send=message=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...message})+'\n')
require('node:readline').createInterface({input:process.stdin}).on('line',async line=>{
  let msg
  try {msg=JSON.parse(line)} catch {return send({id:null,error:{code:-32700,message:'Parse error'}})}
  if(!msg || msg.id===undefined)return
  const {id,method,params}=msg
  if(method==='initialize')return send({id,result:{protocolVersion:params?.protocolVersion||'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'thinkgs_scp',version:'1.0.0'}}})
  if(method==='ping')return send({id,result:{}})
  if(method==='tools/list')return send({id,result:{tools:[tool]}})
  if(method!=='tools/call')return send({id,error:{code:-32601,message:'Unknown method'}})
  try {
    const value=await invoke(params)
    send({id,result:{content:[{type:'text',text:JSON.stringify(value)}],isError:value?.ok===false}})
  } catch(e) {
    send({id,result:{isError:true,content:[{type:'text',text:/^(SCP_[A-Z_]+|WORLD_SCOPE_CHANGED)$/.test(e.message)?e.message:'SCP_EXPIRED'}]}})
  }
})
`
