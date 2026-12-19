function projectTemplate(runtime, integration = 'general') {
  if (integration === 'discord' && runtime === 'python') {
    return {
      startupFile: 'main.py',
      files: [
        { path: 'main.py', content: `import os\nimport discord\n\nintents = discord.Intents.default()\nintents.message_content = True\nclient = discord.Client(intents=intents)\n\n@client.event\nasync def on_ready():\n    print(f"Ready as {client.user}")\n\n@client.event\nasync def on_message(message):\n    if message.author.bot:\n        return\n    if message.content.strip() == "!ping":\n        await message.reply("Pong!")\n\nif __name__ == "__main__":\n    token = os.environ.get("DISCORD_TOKEN")\n    if not token:\n        raise RuntimeError("Set DISCORD_TOKEN in Studio → Environment variables")\n    client.run(token)\n` },
        { path: 'requirements.txt', content: 'discord.py>=2.4,<3\n' }
      ]
    };
  }
  if (integration === 'discord') {
    return {
      startupFile: 'index.js',
      files: [
        { path: 'index.js', content: `const { Client, GatewayIntentBits } = require('discord.js');\n\nconst token = process.env.DISCORD_TOKEN;\nif (!token) throw new Error('Set DISCORD_TOKEN in Studio → Environment variables');\n\nconst client = new Client({\n  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent]\n});\n\nclient.once('ready', () => console.log(\`Ready as \${client.user.tag}\`));\nclient.on('messageCreate', async (message) => {\n  if (message.author.bot) return;\n  if (message.content.trim() === '!ping') await message.reply('Pong!');\n});\nclient.login(token);\n` },
        { path: 'package.json', content: JSON.stringify({ name: 'my-discord-bot', version: '1.0.0', private: true, main: 'index.js', scripts: { start: 'node index.js' }, dependencies: { 'discord.js': '14.28.1' } }, null, 2) },
        { path: 'README.md', content: '# Discord bot\n\nInstall the package in this folder with `npm install`, add DISCORD_TOKEN in Studio → Environment variables, then run locally. Enable Message Content Intent in the Discord Developer Portal.\n' }
      ]
    };
  }
  if (runtime === 'python') {
    return {
      startupFile: 'main.py',
      files: [{ path: 'main.py', content: `"""Your local Python bot starts here."""\n\ndef main():\n    print("e&Bot Python bot is running")\n    print("Add your bot logic, then save and run again.")\n\nif __name__ == "__main__":\n    main()\n` }, { path: 'requirements.txt', content: '# Add Python packages here, one per line.\n' }]
    };
  }
  return {
    startupFile: 'index.js',
    files: [{ path: 'index.js', content: `// Your local JavaScript bot starts here.\nconsole.log("e&Bot JavaScript bot is running");\nconsole.log("Add your bot logic, then save and run again.");\n` }, { path: 'package.json', content: JSON.stringify({ name: 'my-ebot', version: '1.0.0', private: true, description: 'A bot created with e&Bot', main: 'index.js', scripts: { start: 'node index.js' } }, null, 2) }]
  };
}

module.exports = { projectTemplate };
