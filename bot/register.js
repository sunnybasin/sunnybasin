import {commands} from './src/commands.js';
const {DISCORD_APPLICATION_ID:id,DISCORD_BOT_TOKEN:token,DISCORD_GUILD_ID:guild}=process.env;
if(!id||!token) throw Error('Set DISCORD_APPLICATION_ID and DISCORD_BOT_TOKEN locally');
const r=await fetch(`https://discord.com/api/v10/applications/${id}${guild?`/guilds/${guild}`:''}/commands`,{method:'PUT',headers:{Authorization:`Bot ${token}`,'Content-Type':'application/json'},body:JSON.stringify(process.argv.includes("--clear")?[]:commands)});console.log(r.status,await r.text());if(!r.ok)process.exitCode=1;
