function pythonClient() {
  return [
    'import json',
    'import urllib.request',
    '',
    'class EBotClient:',
    '    def __init__(self, base_url, token):',
    '        self.base_url = base_url.rstrip("/")',
    '        self.token = token',
    '',
    '    def _request(self, method, path, payload=None):',
    '        body = None if payload is None else json.dumps(payload).encode("utf-8")',
    '        request = urllib.request.Request(',
    '            self.base_url + path, data=body, method=method,',
    '            headers={"Authorization": "Bearer " + self.token, "Content-Type": "application/json"}',
    '        )',
    '        with urllib.request.urlopen(request, timeout=15) as response:',
    '            raw = response.read().decode("utf-8")',
    '            return json.loads(raw) if raw else {}',
    '',
    '    def heartbeat(self, status="online", message=""):',
    '        return self._request("POST", "/bot/heartbeat", {"status": status, "runtime": "python", "message": message})',
    '',
    '    def commands(self):',
    '        return self._request("GET", "/bot/commands").get("commands", [])',
    '',
    '    def complete(self, command_id, success=True, result=""):',
    '        return self._request("POST", "/bot/commands/" + command_id + "/complete", {"success": success, "result": result})',
    '',
    '    def log(self, message, level="info"):',
    '        return self._request("POST", "/bot/logs", {"message": str(message), "level": level})',
    '',
    '    def reply(self, message):',
    '        return self._request("POST", "/bot/logs", {"message": str(message), "kind": "chat"})',
    ''
  ].join('\n');
}

function javascriptClient() {
  return [
    'class EBotClient {',
    '  constructor(baseUrl, token) {',
    '    if (!baseUrl || !token) throw new Error("Set EBOT_API_URL and EBOT_API_TOKEN first.");',
    '    this.baseUrl = baseUrl.replace(/\\/$/, "");',
    '    this.token = token;',
    '  }',
    '  async request(method, path, payload) {',
    '    const response = await fetch(this.baseUrl + path, {',
    '      method: method,',
    '      headers: { Authorization: "Bearer " + this.token, "Content-Type": "application/json" },',
    '      body: payload === undefined ? undefined : JSON.stringify(payload)',
    '    });',
    '    const result = await response.json().catch(() => ({}));',
    '    if (!response.ok) throw new Error(result.error || "e&Bot API error (" + response.status + ")");',
    '    return result;',
    '  }',
    '  heartbeat(status, message) { return this.request("POST", "/bot/heartbeat", { status: status || "online", runtime: "javascript", message: message || "" }); }',
    '  async commands() { return (await this.request("GET", "/bot/commands")).commands || []; }',
    '  complete(id, success, result) { return this.request("POST", "/bot/commands/" + id + "/complete", { success: success !== false, result: result || "" }); }',
    '  log(message, level) { return this.request("POST", "/bot/logs", { message: String(message), level: level || "info" }); }',
    '  reply(message) { return this.request("POST", "/bot/logs", { message: String(message), kind: "chat" }); }',
    '}',
    'module.exports = { EBotClient };',
    ''
  ].join('\n');
}

function projectTemplate(runtime, integration = 'general') {
  if (integration === 'discord' && runtime === 'python') {
    const main = [
      'import asyncio',
      'import os',
      'import discord',
      'from ebot_client import EBotClient',
      '',
      'api = EBotClient(os.environ["EBOT_API_URL"], os.environ["EBOT_API_TOKEN"])',
      'token = os.environ["DISCORD_TOKEN"]',
      'intents = discord.Intents.default()',
      'intents.message_content = True',
      'client = discord.Client(intents=intents)',
      '',
      'async def api_loop():',
      '    while not client.is_closed():',
      '        try:',
      '            await asyncio.to_thread(api.heartbeat, "online", "Discord bot connected")',
      '            for command in await asyncio.to_thread(api.commands):',
      '                command_id = command["id"]',
      '                message = command.get("payload", {}).get("text", "")',
      '                try:',
      '                    if command["command_type"] == "message":',
      '                        await asyncio.to_thread(api.reply, "You said: " + message)',
      '                    elif command["command_type"] == "status":',
      '                        await asyncio.to_thread(api.reply, "Discord bot is online.")',
      '                    elif command["command_type"] == "stop":',
      '                        await asyncio.to_thread(api.reply, "Stopping Discord bot.")',
      '                        await asyncio.to_thread(api.complete, command_id)',
      '                        await client.close()',
      '                        return',
      '                    elif command["command_type"] == "restart":',
      '                        await asyncio.to_thread(api.reply, "Restart the script on your PC to restart this bot.")',
      '                    await asyncio.to_thread(api.complete, command_id)',
      '                except Exception as error:',
      '                    await asyncio.to_thread(api.complete, command_id, False, str(error))',
      '                    await asyncio.to_thread(api.log, str(error), "error")',
      '        except Exception as error:',
      '            print("e&Bot API:", error)',
      '        await asyncio.sleep(3)',
      '',
      '@client.event',
      'async def on_ready():',
      '    print("Discord connected as " + str(client.user))',
      '    if not getattr(client, "_ebot_api_started", False):',
      '        client._ebot_api_started = True',
      '        asyncio.create_task(api_loop())',
      '',
      '@client.event',
      'async def on_message(message):',
      '    if message.author.bot:',
      '        return',
      '    if message.content.strip() == "!ping":',
      '        await message.reply("Pong!")',
      '        await asyncio.to_thread(api.reply, "Discord replied to !ping")',
      '',
      'client.run(token)',
      ''
    ].join('\n');
    return {
      startupFile: 'main.py',
      files: [
        { path: 'main.py', content: main },
        { path: 'ebot_client.py', content: pythonClient() },
        { path: 'requirements.txt', content: 'discord.py>=2.4,<3\n' },
        { path: 'README.md', content: '# e&Bot Discord bot\n\nRuns on your PC. Generate a project API token in Studio → Bot API and set EBOT_API_URL and EBOT_API_TOKEN in the terminal you use to start the script. Set DISCORD_TOKEN from the Discord Developer Portal, then install requirements and run main.py. Enable Message Content Intent in Discord.\n' }
      ]
    };
  }

  if (integration === 'discord') {
    const main = [
      'const { Client, GatewayIntentBits } = require("discord.js");',
      'const { EBotClient } = require("./ebot-client");',
      'const discordToken = process.env.DISCORD_TOKEN;',
      'if (!discordToken) throw new Error("Set DISCORD_TOKEN on your PC.");',
      'const api = new EBotClient(process.env.EBOT_API_URL, process.env.EBOT_API_TOKEN);',
      'const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent] });',
      'let running = true;',
      'client.once("ready", () => console.log("Discord connected as " + client.user.tag));',
      'client.on("messageCreate", async (message) => {',
      '  if (message.author.bot) return;',
      '  if (message.content.trim() === "!ping") {',
      '    await message.reply("Pong!");',
      '    await api.reply("Discord replied to !ping");',
      '  }',
      '});',
      'async function apiLoop() {',
      '  while (running) {',
      '    try {',
      '      await api.heartbeat("online", "Discord bot connected");',
      '      for (const command of await api.commands()) {',
      '        try {',
      '          const message = command.payload && command.payload.text ? command.payload.text : "";',
      '          if (command.command_type === "message") await api.reply("You said: " + message);',
      '          else if (command.command_type === "status") await api.reply("Discord bot is online.");',
      '          else if (command.command_type === "stop") { await api.reply("Stopping Discord bot."); running = false; await client.destroy(); }',
      '          else if (command.command_type === "restart") await api.reply("Restart this script on your PC to restart the bot.");',
      '          await api.complete(command.id, true);',
      '        } catch (error) { await api.complete(command.id, false, error.message); await api.log(error.message, "error"); }',
      '      }',
      '    } catch (error) { console.error("e&Bot API:", error.message); }',
      '    if (running) await new Promise((resolve) => setTimeout(resolve, 3000));',
      '  }',
      '  try { await api.heartbeat("offline", "Bot stopped"); } catch {}',
      '}',
      'client.login(discordToken);',
      'apiLoop().catch((error) => console.error(error));',
      'process.on("SIGINT", () => { running = false; client.destroy(); });',
      ''
    ].join('\n');
    return {
      startupFile: 'index.js',
      files: [
        { path: 'index.js', content: main },
        { path: 'ebot-client.js', content: javascriptClient() },
        { path: 'package.json', content: JSON.stringify({ name: 'my-discord-bot', version: '1.0.0', private: true, main: 'index.js', scripts: { start: 'node index.js' }, dependencies: { 'discord.js': '14.28.1' } }, null, 2) },
        { path: 'README.md', content: '# e&Bot Discord bot\n\nRuns on your PC. Generate a project API token in Studio → Bot API and set EBOT_API_URL and EBOT_API_TOKEN in the terminal you use to start the script. Set DISCORD_TOKEN from the Discord Developer Portal, install packages, and run node index.js. Enable Message Content Intent in Discord.\n' }
      ]
    };
  }


  // Bot programs run as local processes and connect to e&Bot only over HTTPS.
  if (runtime === 'python') {
    const main = [
      'import os',
      'import time',
      'from ebot_client import EBotClient',
      '',
      'api = EBotClient(os.environ["EBOT_API_URL"], os.environ["EBOT_API_TOKEN"])',
      'running = True',
      'api.heartbeat("online", "Python bot connected")',
      'api.log("Bot connected to the e&Bot API")',
      '',
      'try:',
      '    while running:',
      '        try:',
      '            api.heartbeat("online")',
      '            for command in api.commands():',
      '                command_id = command["id"]',
      '                kind = command["command_type"]',
      '                message = command.get("payload", {}).get("text", "")',
      '                try:',
      '                    if kind == "message":',
      '                        api.reply("You said: " + message)',
      '                    elif kind == "status":',
      '                        api.reply("I am online.")',
      '                    elif kind == "stop":',
      '                        api.reply("Stopping this local bot.")',
      '                        running = False',
      '                    elif kind == "restart":',
      '                        api.reply("Restart requested. Restart this script on your PC.")',
      '                    elif kind == "start":',
      '                        api.reply("This bot is already running.")',
      '                    api.complete(command_id)',
      '                except Exception as error:',
      '                    api.complete(command_id, False, str(error))',
      '                    api.log(str(error), "error")',
      '        except Exception as error:',
      '            print("e&Bot API:", error)',
      '        if running:',
      '            time.sleep(3)',
      'finally:',
      '    try:',
      '        api.heartbeat("offline", "Bot stopped")',
      '    except Exception:',
      '        pass',
      ''
    ].join('\n');
    return {
      startupFile: 'main.py',
      files: [
        { path: 'main.py', content: main },
        { path: 'ebot_client.py', content: pythonClient() },
        { path: 'requirements.txt', content: '# Uses Python standard library only.\n' },
        { path: 'README.md', content: '# e&Bot Python bot\n\nThis script runs on your PC, not on the e&Bot website. In Studio, open Bot API and generate a project token. Set EBOT_API_URL and EBOT_API_TOKEN in the terminal you use to start the script, then run python main.py.\n\nThe bot sends heartbeats and logs to e&Bot, polls messages from Studio Chat, and replies through the API. Keep the token private. Regenerate it in Studio if it is exposed.\n' }
      ]
    };
  }

  const main = [
    'const { EBotClient } = require("./ebot-client");',
    '',
    'const api = new EBotClient(process.env.EBOT_API_URL, process.env.EBOT_API_TOKEN);',
    'const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));',
    '',
    'async function main() {',
    '  let running = true;',
    '  await api.heartbeat("online", "JavaScript bot connected");',
    '  await api.log("Bot connected to the e&Bot API");',
    '  process.on("SIGINT", () => { running = false; });',
    '  try {',
    '    while (running) {',
    '      try {',
    '        await api.heartbeat("online");',
    '        for (const command of await api.commands()) {',
    '          try {',
    '            const message = command.payload && command.payload.text ? command.payload.text : "";',
    '            if (command.command_type === "message") await api.reply("You said: " + message);',
    '            else if (command.command_type === "status") await api.reply("I am online.");',
    '            else if (command.command_type === "stop") { await api.reply("Stopping this local bot."); running = false; }',
    '            else if (command.command_type === "restart") await api.reply("Restart requested. Restart this script on your PC.");',
    '            else if (command.command_type === "start") await api.reply("This bot is already running.");',
    '            await api.complete(command.id, true);',
    '          } catch (error) {',
    '            await api.complete(command.id, false, error.message);',
    '            await api.log(error.message, "error");',
    '          }',
    '        }',
    '      } catch (error) {',
    '        console.error("e&Bot API:", error.message);',
    '      }',
    '      if (running) await sleep(3000);',
    '    }',
    '  } finally {',
    '    try { await api.heartbeat("offline", "Bot stopped"); } catch {}',
    '  }',
    '}',
    '',
    'main().catch((error) => { console.error(error); process.exitCode = 1; });',
    ''
  ].join('\n');

  return {
    startupFile: 'index.js',
    files: [
      { path: 'index.js', content: main },
      { path: 'ebot-client.js', content: javascriptClient() },
      { path: 'package.json', content: JSON.stringify({ name: 'my-ebot', version: '1.0.0', private: true, main: 'index.js', scripts: { start: 'node index.js' } }, null, 2) },
      { path: 'README.md', content: '# e&Bot JavaScript bot\n\nThis script runs on your PC, not on the e&Bot website. In Studio, open Bot API and generate a project token. Set EBOT_API_URL and EBOT_API_TOKEN in the terminal you use to start the script, then run node index.js.\n\nThe bot sends heartbeats and logs to e&Bot, polls messages from Studio Chat, and replies through the API. Keep the token private. Regenerate it in Studio if it is exposed.\n' }
    ]
  };
}

module.exports = { projectTemplate };
