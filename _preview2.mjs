import { spawn } from 'node:child_process'
import fs from 'node:fs'
import WebSocket from 'ws'
const ids = process.argv[2]; const outFile = process.argv[3]
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--remote-debugging-port=9334', '--window-size=1300,1400', '--no-first-run', `--user-data-dir=${process.env.TEMP}/chrome-prev2`, 'about:blank'], { stdio: 'ignore' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let targets
for (let i = 0; i < 40; i++) { try { targets = await (await fetch('http://127.0.0.1:9334/json')).json(); if (targets.length) break } catch {} await sleep(500) }
const page = targets.find((t) => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((r) => ws.on('open', r))
let id = 0; const pending = new Map()
ws.on('message', (m) => { const d = JSON.parse(m); if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result); pending.delete(d.id) } else if (d.method === 'Runtime.exceptionThrown') console.log('EXC', JSON.stringify(d.params.exceptionDetails).slice(0, 400)); else if (d.method === 'Runtime.consoleAPICalled' && true) console.log('CON', d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300)) })
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
await send('Page.enable'); await send('Runtime.enable')
await send('Emulation.setDeviceMetricsOverride', { width: 1300, height: 1400, deviceScaleFactor: 1, mobile: false })
await send('Page.navigate', { url: `http://localhost:5199/_preview2.html?ids=${ids}` })
for (let i = 0; i < 40; i++) { await sleep(1000); const r = await send('Runtime.evaluate', { expression: 'document.title' }); if (r.result.value === 'done') break }
const dbg = await send('Runtime.evaluate', { expression: 'document.title + " | canvases:" + document.querySelectorAll("canvas").length + " | " + document.body.innerText.slice(0,200)' }); console.log('PAGE', JSON.stringify(dbg.result.value))
const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })
fs.writeFileSync(outFile, Buffer.from(shot.data, 'base64'))
ws.close(); chrome.kill(); process.exit(0)
