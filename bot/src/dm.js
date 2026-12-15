// Explicit recipients only. Do not broadcast to an entire server or role.
// Files are downloaded once after confirmation and re-uploaded to each DM.
const API = "https://discord.com/api/v10";
const MAX_USERS = 10, MAX_FILES = 5, MAX_BYTES = 8 * 1024 * 1024;
const SNOWFLAKE = /^\d{17,20}$/;
const permit = p => (BigInt(p || "0") & 40n) !== 0n;
const cdn = url => {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.username || u.password || !["cdn.discordapp.com","media.discordapp.net"].includes(u.hostname)) throw Error("Invalid Discord attachment URL.");
    return u;
};
const filename = n => String(n || "evidence").replace(/[\x00-\x1f\x7f/\\]/g,"_").slice(0,100);
export function makeDmDraft(i, options) {
    if (!permit(i.member?.permissions)) throw Error("Manage Server required.");
    const ids = [...new Set([options.user,...Array.from({length:MAX_USERS-1},(_,j)=>options["user"+(j+2)])].filter(Boolean))];
    if (!ids.length || ids.length > MAX_USERS || ids.some(x=>!SNOWFLAKE.test(x))) throw Error("Choose 1–10 server members.");
    const content = String(options.message || "").trim();
    if (content.length > 2000) throw Error("Messages must be 2,000 characters or fewer.");
    const fileIds = [...new Set(Array.from({length:MAX_FILES},(_,j)=>options[j===0?"attachment":"attachment"+(j+1)]).filter(Boolean))];
    const attachments = fileIds.map(id=>{
        const f = i.data.resolved?.attachments?.[id];
        if (!f || !Number.isSafeInteger(f.size) || f.size<=0 || f.size>MAX_BYTES) throw Error("Invalid attachment or size.");
        return {url:cdn(f.url).href,filename:filename(f.filename),size:f.size};
    });
    if (attachments.reduce((sum,f)=>sum+f.size,0)>MAX_BYTES) throw Error("Attachments must total 8 MiB or less.");
    if (!content && !attachments.length) throw Error("Enter a message or attach a file.");
    return {name:"dm",ids,body:{content,allowed_mentions:{parse:[]}},attachments};
}
function timeout(deadline) {
    const remaining = deadline-Date.now();
    if (remaining<=0) throw Error("Send time limit reached.");
    return AbortSignal.timeout(Math.min(6000,remaining));
}
async function api(e,path,method,body,deadline) {
    const multipart = body instanceof FormData;
    const r = await fetch(API+path,{
        method,
        headers:{Authorization:"Bot "+e.DISCORD_BOT_TOKEN,...(multipart?{}:{"Content-Type":"application/json"})},
        ...(body===undefined?{}:{body:multipart?body:JSON.stringify(body)}),
        signal:timeout(deadline)
    });
    if (!r.ok) {const err=Error("Discord HTTP "+r.status);err.status=r.status;throw err;}
    return r.status===204?null:r.json();
}
export async function sendBulkDM(e,i,record) {
    if (!permit(i.member?.permissions)) throw Error("Manage Server required.");
    const ids = [...new Set(record.ids||[])];
    if (!ids.length || ids.length>MAX_USERS || ids.some(x=>!SNOWFLAKE.test(x))) throw Error("Invalid recipient list.");
    const content = String(record.body?.content || "");
    const files = record.attachments||[];
    if (!Array.isArray(files)||files.length>MAX_FILES||files.some(f=>!Number.isSafeInteger(f.size)||f.size<=0)||files.reduce((sum,f)=>sum+f.size,0)>MAX_BYTES||content.length>2000||(!content&&!files.length)) throw Error("Invalid message or attachments.");
    const deadline=Date.now()+23000;
    let bytes=0;
    const blobs=[];
    for (const f of files) {
        const res = await fetch(cdn(f.url),{redirect:"manual",signal:timeout(deadline)});
        if (!res.ok) throw Error("Could not retrieve an attachment. Run /dm again with fresh files.");
        const blob=await res.blob();
        bytes+=blob.size;
        if (blob.size!==f.size || bytes>MAX_BYTES) throw Error("Attachment size mismatch or limit exceeded.");
        blobs.push({blob,filename:filename(f.filename)});
    }
    let sent=0, notSent=0, unconfirmed=0, stopped=false;
    const lines=[];
    for (const u of ids) {
        if (stopped || Date.now()>=deadline) {notSent++;lines.push(`<@${u}> — not attempted`);continue;}
        let attempted=false;
        try {
            const member = await api(e,`/guilds/${i.guild_id}/members/${u}`,"GET",undefined,deadline);
            if (member?.user?.bot || !member?.user) {notSent++;lines.push(`<@${u}> — skipped (not a human member)`);continue;}
            const channel=await api(e,"/users/@me/channels","POST",{recipient_id:u},deadline);
            const payload={...(content?{content}:{}),allowed_mentions:{parse:[]}};
            let body=payload;
            if (blobs.length) {
                body=new FormData();
                body.append("payload_json",JSON.stringify(payload));
                blobs.forEach((f,j)=>body.append(`files[${j}]`,f.blob,f.filename));
            }
            attempted=true;
            await api(e,`/channels/${channel.id}/messages`,"POST",body,deadline);
            sent++;lines.push(`<@${u}> — sent`);
        } catch (err) {
            if (err.status===429) stopped=true; // respect Discord limits; no automatic repeat sends
            if (attempted && (!err.status || err.status>=500)) {unconfirmed++;lines.push(`<@${u}> — delivery not confirmed`);}
            else {notSent++;lines.push(`<@${u}> — not sent${err.status?" (HTTP "+err.status+")":""}`);}
        }
    }
    return `Sent: ${sent}/${ids.length} | Not sent: ${notSent} | Unconfirmed: ${unconfirmed}\n`+lines.join("\n")+(stopped?"\nStopped because Discord rate-limited the request.":"")+(unconfirmed?"\nCheck uncertain deliveries before sending again.":"");
}
