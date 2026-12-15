// Short-lived, single-use drafts. No sent-message history.
export async function preview(env,i,record){
 const id=crypto.randomUUID(), expires=Math.floor(Date.now()/1000)+60;
 const data={...record,kind:'confirmation',guild:i.guild_id,user:i.member.user.id};
 await env.DB.prepare('INSERT INTO sessions VALUES (?,?,?)').bind(id,JSON.stringify(data),expires).run();
 const destination=record.channel?`<#${record.channel}>`:record.ids.map(x=>`<@${x}>`).join(', ');
 const files=(record.attachments||[]).map(a=>String(a.filename).replace(/[\r\n]/g,' '));
 const content=`**Confirm ${record.name}**\nDestination: ${destination}${record.name==='dm'?' ('+record.ids.length+' recipients)':''}${files.length?'\nAttachments ('+files.length+'): '+files.join(', '):''}\nExpires <t:${expires}:R>.`;
 const body=record.body;
 return {content:content.slice(0,2000),embeds:body.embeds||[{description:body.content||'(empty)'}],allowed_mentions:{parse:[]},components:[{type:1,components:[{type:2,style:3,label:'Confirm & Send',custom_id:`confirm:send:${id}`},{type:2,style:4,label:'Cancel',custom_id:`confirm:cancel:${id}`}]}],...(body.embeds&&body.content?{content:(content+'\nPing: '+body.content).slice(0,2000)}:{})};
}
export async function consume(env,i,id){
 const row=await env.DB.prepare('SELECT data FROM sessions WHERE id=? AND expires>unixepoch()').bind(id).first();
 if(!row)return null;
 const data=JSON.parse(row.data);
 if(data.kind!=='confirmation'||data.guild!==i.guild_id||data.user!==i.member.user.id)return null;
 const r=await env.DB.prepare('DELETE FROM sessions WHERE id=? AND expires>unixepoch()').bind(id).run();
 return r.meta.changes===1?data:null;
}
