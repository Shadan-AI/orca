import { terminalRead, beginTerminalSession, terminalScope } from './terminal-scope'
import { terminalMcpArgs } from './terminal-mcp'
import { installTerminalBin } from './terminal-bin'
import { terminalModel } from '../bots/managed/terminal-model-argument'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { writeFile, rename } from 'node:fs/promises'
import { gatewayAgent, gatewayLaunch, gatewayRefusal } from '../bots/managed/model-gateway'
import { claudeToolSearchEnv } from '../claude/structured/launch/claude-managed-account-env'
import { gatewayCliPatch } from '../bots/managed/gateway-launch'

// This private channel is never registered as a workspace RPC or a network method.
// The owner-only rendezvous file changes on every supervised server start.
export async function bindTerminalGateway(
  profile: string,
  claimResume?: (
    agent: 'claude' | 'codex',
    id: string,
    pane: string,
    pty: string
  ) => Promise<boolean>
) {
  const ticket = randomUUID()
  const pipe =
    process.platform === 'win32'
      ? `\\\\.\\pipe\\cogniton-${randomUUID()}`
      : join(profile, `tg-${process.pid}-${ticket.slice(0, 8)}`)
  const server = createServer((socket) => {
    socket.on('error', () => socket.destroy())
    socket.setTimeout(50000, () => socket.destroy())
    let body = ''
    socket.setEncoding('utf8')
    socket.on('data', (chunk) => {
      body += String(chunk)
      if (body.length > 1024 * 1024) {
        return void socket.destroy()
      }
      if (!body.includes('\n')) {
        return
      }
      socket.pause()
      void (async () => {
        const { token, agent, args, action, session, route, resume } = JSON.parse(body)
        if (token === ticket && action === 'read' && typeof session === 'string') {
          const result = await terminalRead(session, args)
          socket.end(JSON.stringify({ result }))
          return
        }
        const scope = terminalScope(route)
        if (route !== undefined && !scope) {
          throw new Error('SCP_EXPIRED')
        }
        if (
          token !== ticket ||
          !gatewayAgent(agent) ||
          !Array.isArray(args) ||
          !args.every((v) => typeof v === 'string')
        ) {
          return void socket.destroy()
        }
        const model = terminalModel(args, agent)
        const launchId = randomUUID()
        const access = await gatewayLaunch(
          agent,
          launchId,
          agent === 'codex' ? model : undefined,
          !scope
        )
        if (scope && terminalScope(route) !== scope) {
          throw new Error('SCP_EXPIRED')
        }
        if (scope?.switching && resume !== undefined) {
          throw new Error('GATEWAY_RESUME_BUSY')
        }
        if (resume !== undefined) {
          if (!access) {
            throw new Error('GATEWAY_SELECT_FIRST')
          }
          if (
            !scope?.boundPty ||
            scope.turn ||
            typeof resume !== 'string' ||
            !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(resume) ||
            !claimResume
          ) {
            throw new Error('GATEWAY_RESUME_BUSY')
          }
          scope.switching = true
          try {
            if (
              !(await claimResume(agent, resume, scope.pane, scope.boundPty)) ||
              terminalScope(route) !== scope
            ) {
              throw new Error('GATEWAY_RESUME_BUSY')
            }
          } catch (error) {
            scope.switching = false
            throw error
          }
        }
        const patch = access ? gatewayCliPatch(access, args) : { direct: true, env: {} }
        const env = agent === 'claude' ? await claudeToolSearchEnv(patch.env, model) : patch.env
        if (scope && terminalScope(route) !== scope) {
          throw new Error('SCP_EXPIRED')
        }
        const sessionId = scope && beginTerminalSession(scope, agent, access, launchId)
        const switchArgs = resume && access ? ['--model', access.model] : []
        const extra = sessionId ? terminalMcpArgs(profile, agent) : []
        socket.end(
          JSON.stringify({
            ...patch,
            args: [...('args' in patch ? patch.args : []), ...extra, ...switchArgs],
            env: sessionId ? { ...env, ORCA_SCP_SESSION: sessionId } : env
          })
        )
      })().catch((error) =>
        socket.end(
          JSON.stringify({
            error:
              error?.message === 'GATEWAY_SELECT_FIRST'
                ? '请先在智元世界 Client 选择已授权的模型。'
                : error?.message === 'GATEWAY_RESUME_BUSY'
                  ? '请保存工作并退出原 Agent，确认原终端已关闭后，在新的独立终端按原会话 ID 续接。'
                  : /^(SCP_[A-Z_]+|WORLD_SCOPE_CHANGED)$/.test(error?.message)
                    ? error.message
                    : gatewayRefusal(error?.message)
                      ? error.message
                      : '网关授权不可用'
          })
        )
      )
    })
  })
  server.maxConnections = 16
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(pipe, () => {
      server.off('error', reject)
      resolve()
    })
  })
  server.unref()
  const file = join(profile, 'terminal-gateway.json')
  try {
    await writeFile(`${file}.${ticket}`, JSON.stringify({ pipe, token: ticket }), {
      mode: 0o600,
      flag: 'wx'
    })
    await rename(`${file}.${ticket}`, file)
  } catch (error) {
    server.close()
    throw error
  }
  const uninstall = await installTerminalBin(profile, terminalLauncher).catch((error) => {
    server.close()
    throw error
  })
  return () => {
    uninstall()
    server.close()
  }
}

// Standalone launcher for the bundled Node. Keep argv intact and send no shell
// environment to Orca. The per-launch key never appears in a file or argv.
export const terminalLauncher = String.raw`
let [agent,requested,...args] = process.argv.slice(2)
let resume
if(agent==='orca-switch-model'){
  if(args.length!==2 || !['claude','codex'].includes(args[0]) || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(args[1])){
    console.error('Usage: orca-switch-model <claude|codex> <session-uuid>')
    process.exit(2)
  }
  ;[agent,resume]=args
  args=[agent==='claude'?'--resume':'resume',resume]
}
const path=require('node:path'),fs=require('node:fs')
const route=process.env.ORCA_TERMINAL_ROUTE
const win=process.platform==='win32'
function resolveProgram(){
  if(requested!=='@path')return requested
  const dir=path.join(__dirname,'terminal-bin')
  const ownPath=p=>path.relative(dir,p)===''
  for(const part of (process.env.PATH||'').split(path.delimiter)){
    if(!path.isAbsolute(part) || ownPath(part))continue
    for(const suffix of win?['.exe','.cmd']:['']){
      const file=path.join(part,agent+suffix)
      try{
        fs.accessSync(file,fs.constants.X_OK)
        if(fs.statSync(file).isFile() && !ownPath(path.dirname(fs.realpathSync(file))))return file
      }catch{}
    }
  }
  throw new Error('missing CLI')
}
let program
function run(patch) {
  if(patch.error) throw new Error(patch.error)
  const env = {...process.env}
  if(route){
    const key=Object.keys(env).find(k=>k.toUpperCase()==='PATH')
    if(key)env[key]=env[key].split(path.delimiter).filter(p=>p!==env.ORCA_TERMINAL_BIN).join(path.delimiter)
  }
  delete env.ORCA_TERMINAL_BIN
  delete env.ORCA_TERMINAL_ROUTE
  delete env.ORCA_SCP_SESSION
  const blocked = new Set(patch.envToDelete || [])
  for(const name of Object.keys(env))if(blocked.has(name.toUpperCase()))delete env[name]
  if (env.ENABLE_TOOL_SEARCH !== undefined && patch.env) delete patch.env.ENABLE_TOOL_SEARCH
  Object.assign(env,patch.env)
  const argv = [...(patch.args || []), ...args]
  if(win && /\.cmd$/i.test(program)){
    const script=path.join(path.dirname(program),'node_modules',agent==='codex'?'@openai/codex/bin/codex.js':'@anthropic-ai/claude-code/cli.js')
    if(!fs.existsSync(script))throw new Error('unsupported CLI wrapper')
    argv.unshift(script)
    program=process.execPath
  }
  if (process.execve && process.platform !== 'win32') process.execve(program,[program,...argv],env)
  const child = require('node:child_process').spawnSync(program,argv,{env,stdio:'inherit'})
  process.exit(child.status ?? 1)
}
async function launch(){
  program=resolveProgram()
  const managed=path.join(require('node:os').homedir(),'.cogniton','agents','bin',agent+(win?'.cmd':''))
  if(path.resolve(program)===managed && fs.readFileSync(managed,'utf8').includes('Cogniton '+path.basename(__dirname))){
    const target=process.env['ORCA_TERMINAL_PROGRAM_'+agent.toUpperCase()]
    if(!target || !path.isAbsolute(target)||target===program)throw new Error('missing installation')
    program=target
  }
  if (args.length===1 && ['--version','-V','--help','-h'].includes(args[0])) return run({})
  const {pipe,token} = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname,'terminal-gateway.json'),'utf8'))
  const socket=require('node:net').connect(pipe)
  socket.setTimeout(51000,()=>socket.destroy(Error('timeout')))
  socket.write(JSON.stringify({token,agent,args,route,resume})+'\n')
  socket.setEncoding('utf8')
  let body=''
  for await (const data of socket) body+=data
  const patch=JSON.parse(body)
  if(patch.error){console.error(patch.error);process.exit(1)}
  run(patch)
}
launch().catch(error=>{console.error(error?.message==='missing CLI'?'\u672a\u627e\u5230 '+agent+' \u547d\u4ee4\uff0c\u8bf7\u68c0\u67e5\u672c\u673a Agent \u5b89\u88c5\u3002':'\u65e0\u6cd5\u6838\u9a8c\u672c\u673a Agent \u6388\u6743\uff0c\u8bf7\u542f\u52a8\u667a\u5143\u4e16\u754c Client \u5e76\u68c0\u67e5\u8fde\u63a5\u3002');process.exit(1)})
`
