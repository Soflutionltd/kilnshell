import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { visualController, visualTools } from '../dist/handlers/visual.js';
import { connectToServer, closeClient } from './helpers/mcp-client.js';

const window = '12:34';
const frame = { window, field: 'test-field', app: 'org.example.Fixture', title: 'Fixture', active: true,
    left: -100, top: 0, width: 400, height: 300 };
const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZsAAAAASUVORK5CYII=';
const click = { kind: 'click', x: 1, y: 1 };
const env = { KILNSHELL_VISUAL_MODE: 'control', KILNSHELL_VISUAL_APPS: JSON.stringify([frame.app]) };
function session(settings = env, current = frame) {
    const commands = [];
    let clock = 0;
    const run = visualController(async command => {
        commands.push(command);
        if (command.op === 'visual_inspect') return { frame: current, nodes: [], image };
        return { ok: true };
    }, 'darwin', settings, () => clock);
    return { commands, run, advance() { clock += 30001; },
        inspect: async () => JSON.parse((await run('visual_inspect', { window }, false)).content[0].text).snapshot,
        act: (snapshot, action = click) => run('visual_action', { snapshot, action }, false) };
}
test('only explicit local apps are permitted', async () => {
    for (const value of [undefined, '', 'not json', '["*"]', '[]', '["org.example.*"]']) {
        const { run, commands } = session({ ...env, KILNSHELL_VISUAL_APPS: value });
        assert.ok((await run('visual_windows', {}, false)).isError);
        assert.equal(commands.length,0);
    }
    const { run, commands } = session();
    assert.ok((await run('visual_inspect',{window},true)).isError);
    assert.ok((await run('visual_inspect',{window,allowed:['other']},false)).isError);
    assert.equal(commands.length,0);
});
test('read-only and inactive windows never issue a control token',async () => {
    const view = session({...env,KILNSHELL_VISUAL_MODE:'read'});
    assert.equal(await view.inspect(),undefined);
    assert.ok((await view.run('visual_focus',{window},false)).isError);
    assert.equal(await session(env,{...frame,active:false}).inspect(),undefined);
});
test('one frame permits one action before expiry',async () => {
    const { act, inspect, commands, advance }=session();
    const snapshot=await inspect();
    assert.ok(!(await act(snapshot)).isError);
    assert.deepEqual(commands[1].expected,frame);
    assert.ok((await act(snapshot)).isError);
    const old=await inspect();
    advance();
    assert.ok((await act(old)).isError);
    assert.equal(commands.length,3);
});
test('rejects invalid coordinates, control text and arbitrary shortcuts',async () => {
    const { act, inspect, commands }=session();
    for (const action of [{ ...click,x:-1 },{ ...click,y:300 },{kind:'drag',x:0,y:0,toX:400,toY:0},
        {kind:'key',key:'super+q'}, {kind:'type',text:'a\nb'}, {kind:'scroll',x:1,y:1,lines:0}]) {
        assert.ok((await act(await inspect(),action)).isError);
    }
    assert.ok(commands.every(command=>command.op==='visual_inspect'));
});
test('PNG and tree are separate; text, wheel, drag and named keys dispatch',async () => {
    const { run, act, inspect }=session();
    const tree=await run('visual_inspect',{window,image:false},false);
    assert.equal(tree.content.length,1);
    assert.equal((await run('visual_inspect',{window},false)).content[1].mimeType,'image/png');
    for (const action of [{kind:'type',text:'été'}, {kind:'key',key:'tab'}, {kind:'scroll',x:5,y:8,lines:2},
        {kind:'drag',x:1,y:1,toX:3,toY:8},{...click,double:true}]) {
        assert.ok(!(await act(await inspect(),action)).isError);
    }
});
test('Windows uses an explicit executable path and does not expose native diagnostics',async () => {
    const run=visualController(async command => {
        assert.equal(command.allowed[0],'C:\\Tests\\Fixture.exe');
        throw new Error('confidential');
    },'win32',{...env,KILNSHELL_VISUAL_APPS:JSON.stringify(['C:\\Tests\\Fixture.exe'])});
    const response=await run('visual_windows',{},false);
    assert.match(response.content[0].text,/helper/);
    assert.doesNotMatch(JSON.stringify(response),/confidential/);
});
test('serialized calls prevent overlapping input',async () => {
    const {run}=session();
    const first=run('visual_inspect',{window},false);
    assert.ok((await run('visual_focus',{window},false)).isError);
    await first;
});
test('stdio exposes the manifest tools and blocks remote, batch and history',async () => {
    const client=await connectToServer('visual-test',{...process.env,KILNSHELL_VISUAL_MODE:'off'});
    try {
        const listed=(await client.listTools()).tools;
        const manifest=JSON.parse(readFileSync(new URL('../.mcp/manifest.json',import.meta.url)));
        for (const {name} of visualTools) {
            assert.ok(manifest.tools.some(tool=>tool.name===name));
            assert.equal(listed.find(tool=>tool.name===name)?.inputSchema.type,'object');
        }
        const payload={ name:'visual_action',arguments:{snapshot:'invalid',action:{kind:'type',text:'canary-visual-3197'}} };
        assert.ok((await client.callTool(payload)).isError);
        const remote=await client.callTool({name:'visual_windows',arguments:{},_meta:{remote:true}});
        assert.match(remote.content[0].text,/direct local/);
        const batch=await client.callTool({name:'batch',arguments:{calls:[{tool:payload.name,arguments:payload.arguments}]}});
        assert.match(batch.content[0].text,/individual local/);
        const history=await client.callTool({name:'get_recent_tool_calls',arguments:{}});
        assert.ok(!history.isError);
        assert.doesNotMatch(JSON.stringify(history),/canary-visual-3197/);
    } finally { await closeClient(client); }
});
test('macOS grants belong to Kilnshell and do not imply Accessibility', async () => {
    const run=visualController(async input=>input.op==='visual_permissions'
        ? { ok:true, access:{screen:true, accessibility:false} }
        : { frame, image, access:{screen:true, accessibility:false} },'darwin',env);
    const status=await run('visual_permissions',{access:'screen'},false);
    assert.equal(JSON.parse(status.content[0].text).access.accessibility,false);
    const view=await run('visual_inspect',{window},false);
    assert.equal(JSON.parse(view.content[0].text).snapshot,undefined);
    assert.ok((await run('visual_permissions',{access:'accessibility'},true)).isError);
    assert.ok((await run('visual_permissions',{access:'all'},false)).isError);
});
test('typing requires a known editable field from this inspection',async () => {
    const {act,inspect,commands}=session(env,{...frame,field:null});
    assert.ok((await act(await inspect(),{kind:'type',text:'bonjour'})).isError);
    assert.equal(commands.length,1);
});
