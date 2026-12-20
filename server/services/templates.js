function projectTemplate(runtime, integration = 'general') {
  if (integration === 'discord' && runtime === 'python') {
    const main = [
      'import os',
      'import sys',
      'import threading',
      'import discord',
      '',
      'intents = discord.Intents.default()',
      'intents.message_content = True',
      'client = discord.Client(intents=intents)',
      '',
      '@client.event',
      'async def on_ready():',
      '    print("Ready as {}".format(client.user))',
      '',
      '@client.event',
      'async def on_message(message):',
      '    if message.author.bot:',
      '        return',
      '    if message.content.strip() == "!ping":',
      '        await message.reply("Pong!")',
      '',
      'def studio_chat():',
      '    print("Studio chat is ready. Type /help for commands.")',
      '    for raw in sys.stdin:',
      '        message = raw.strip()',
      '        if not message:',
      '            continue',
      '        if message == "/help":',
      '            print("Bot > Commands: /help, /status, /echo <text>")',
      '        elif message == "/status":',
      '            print("Bot > Connected as {}".format(client.user))',
      '        elif message.startswith("/echo "):',
      '            print("Bot >", message[6:])',
      '        else:',
      '            print("Bot > I received:", message)',
      '',
      'if __name__ == "__main__":',
      '    threading.Thread(target=studio_chat, daemon=True).start()',
      '    token = os.environ.get("DISCORD_TOKEN")',
      '    if not token:',
      '        raise RuntimeError("Set DISCORD_TOKEN in Studio → Environment variables")',
      '    client.run(token)'
    ].join('\n');
    return {
      startupFile: 'main.py',
      files: [
        { path: 'main.py', content: main },
        { path: 'requirements.txt', content: 'discord.py>=2.4,<3\n' }
      ]
    };
  }

  if (integration === 'discord') {
    const main = [
      "const readline = require('node:readline');",
      "const { Client, GatewayIntentBits } = require('discord.js');",
      '',
      'const token = process.env.DISCORD_TOKEN;',
      "if (!token) throw new Error('Set DISCORD_TOKEN in Studio → Environment variables');",
      '',
      'const client = new Client({',
      '  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent]',
      '});',
      '',
      "client.once('ready', () => console.log('Ready as ' + client.user.tag));",
      "client.on('messageCreate', async (message) => {",
      '  if (message.author.bot) return;',
      "  if (message.content.trim() === '!ping') await message.reply('Pong!');",
      '});',
      'client.login(token);',
      '',
      "const studioInput = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });",
      "studioInput.on('line', (raw) => {",
      '  const message = raw.trim();',
      '  if (!message) return;',
      "  if (message === '/help') console.log('Bot > Commands: /help, /status, /echo <text>');",
      "  else if (message === '/status') console.log('Bot > Connected as ' + (client.user?.tag || 'starting'));",
      "  else if (message.startsWith('/echo ')) console.log('Bot >', message.slice(6));",
      "  else console.log('Bot > I received:', message);",
      '});'
    ].join('\n');
    return {
      startupFile: 'index.js',
      files: [
        { path: 'index.js', content: main },
        { path: 'package.json', content: JSON.stringify({ name: 'my-discord-bot', version: '1.0.0', private: true, main: 'index.js', scripts: { start: 'node index.js' }, dependencies: { 'discord.js': '14.28.1' } }, null, 2) },
        { path: 'README.md', content: '# Discord bot\n\nInstall dependencies using npm install, add DISCORD_TOKEN in Studio → Environment variables, then run locally. Enable Message Content Intent in the Discord Developer Portal.\n' }
      ]
    };
  }

  if (runtime === 'python') {
    const main = [
      '"""Your local Python bot starts here."""',
      'from datetime import datetime',
      'import sys',
      '',
      'print("e&Bot Python bot is running. Type /help in Studio Chat.")',
      'for raw in sys.stdin:',
      '    message = raw.strip()',
      '    if not message:',
      '        continue',
      '    if message == "/help":',
      '        print("Bot > Commands: /help, /time, /echo <text>, /exit")',
      '    elif message == "/time":',
      '        print("Bot >", datetime.now().strftime("%Y-%m-%d %H:%M:%S"))',
      '    elif message.startswith("/echo "):',
      '        print("Bot >", message[6:])',
      '    elif message == "/exit":',
      '        print("Bot > Use /stop in Studio to stop this process.")',
      '    else:',
      '        print("Bot > You said:", message)'
    ].join('\n');
    return {
      startupFile: 'main.py',
      files: [
        { path: 'main.py', content: main },
        { path: 'requirements.txt', content: '# Add Python packages here, one per line.\n' }
      ]
    };
  }

  const main = [
    '// Your local JavaScript bot starts here.',
    "const readline = require('node:readline');",
    'console.log("e&Bot JavaScript bot is running. Type /help in Studio Chat.");',
    "const studioInput = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });",
    "studioInput.on('line', (raw) => {",
    '  const message = raw.trim();',
    '  if (!message) return;',
    "  if (message === '/help') console.log('Bot > Commands: /help, /time, /echo <text>, /exit');",
    "  else if (message === '/time') console.log('Bot >', new Date().toLocaleString());",
    "  else if (message.startsWith('/echo ')) console.log('Bot >', message.slice(6));",
    "  else if (message === '/exit') console.log('Bot > Use /stop in Studio to stop this process.');",
    "  else console.log('Bot > You said:', message);",
    '});'
  ].join('\n');
  return {
    startupFile: 'index.js',
    files: [
      { path: 'index.js', content: main },
      { path: 'package.json', content: JSON.stringify({ name: 'my-ebot', version: '1.0.0', private: true, description: 'A bot created with e&Bot', main: 'index.js', scripts: { start: 'node index.js' } }, null, 2) }
    ]
  };
}

module.exports = { projectTemplate };
