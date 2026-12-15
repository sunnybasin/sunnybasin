// Database-backed quota review. No Gateway subscription is required.
const CHANNEL = "1581484002148352102";
const GUILD = "1579631020938895372";
const API = "https://discord.com/api/v10";
const statuses = ["pending", "approved", "denied", "revoked", "removed"];
const actions = new Set(["pending", "reviews", "reviewpick", "reviewfind", "reviewlookup", "reviewdetail", "approve", "deny", "revoke", "delete", "reviewdecision"]);
const admin = i => (BigInt(i.member?.permissions || "0") & 8n) !== 0n;
const q = (e, sql, ...args) => e.DB.prepare(sql).bind(...args);
const msg = content => ({ content, allowed_mentions: { parse: [] }, embeds: [], components: [] });
const btn = (label, id, style = 2) => ({type:2, label, style, custom_id:"quota:" + id});
const row = (...components) => ({type:1, components});
const duration = seconds => {const s = Math.max(0, Math.floor(seconds || 0)); return Math.floor(s/3600) + "h " + Math.floor(s%3600/60) + "m " + (s%60) + "s";};
const idFrom = x => /^\d{1,15}$/.test(String(x || "")) && Number.isSafeInteger(Number(x)) ? Number(x) : null;
const actionOf = i => String(i.data?.custom_id || "").split(":");
export function isReviewAction(i) {
    const [prefix, action] = actionOf(i);
    return [3,5].includes(i.type) && prefix === "quota" && actions.has(action);
}
export function reviewModal(i) {
    if (i.type !== 3 || !isReviewAction(i) || i.guild_id !== GUILD || !admin(i)) return null;
    const [, action, raw] = actionOf(i);
    if (action === "reviewfind") return {type:9,data:{custom_id:"quota:reviewlookup",title:"Find submission",components:[{type:18,label:"Submission ID",component:{type:4,style:1,custom_id:"id",required:true,max_length:15}}]}};
    if (!["deny","revoke","delete"].includes(action)) return null;
    const id = idFrom(raw);
    if (!id) return null;
    const title = {deny:"Deny submission",revoke:"Revoke approval",delete:"Remove submission record"}[action];
    return {type:9,data:{custom_id:"quota:reviewdecision:"+action+":"+id,title,components:[{type:18,label:"Reason (submitting confirms action)",component:{type:4,style:2,custom_id:"reason",required:true,max_length:500}}]}};
}
function formValue(i, id) {
    return (i.data.components || []).flatMap(x => x.component ? [x.component] : x.components || []).find(c => c.custom_id === id)?.value;
}
async function list(e, g, status = "pending") {
    if (!statuses.includes(status)) status = "pending";
    const {results} = await q(e,"SELECT id,member,started,ended FROM quota_sessions WHERE guild=? AND status=? ORDER BY id DESC LIMIT 25",g,status).all();
    const components = [
        row(...statuses.map(s=>btn(s[0].toUpperCase()+s.slice(1),"reviews:"+s,s===status?1:2))),
    ];
    if (results.length) components.push(row({type:3,custom_id:"quota:reviewpick",placeholder:"Select a submission",min_values:1,max_values:1,options:results.map(r=>({label:"Submission #"+r.id,value:String(r.id),description:("Member "+r.member+" | "+duration(r.ended-r.started)).slice(0,100)}))}));
    components.push(row(btn("Find by ID","reviewfind",1),btn("Back to Admin","admin")));
    return {embeds:[{title:"Review Submissions",color:0x5865f2,description:results.length ? "Select a "+status+" submission, or find any submission by ID. The latest 25 are shown." : "No "+status+" submissions."}],components,allowed_mentions:{parse:[]}};
}
async function evidence(e, r) {
    if (!r.review_message) return {label:"No review message recorded"};
    const path = "/channels/"+CHANNEL+"/messages/"+r.review_message;
    try {
        const res = await fetch(API+path,{headers:{Authorization:"Bot "+e.DISCORD_BOT_TOKEN}});
        if (res.ok) {
            const data = await res.json();
            return {label:"Original message available ("+(data.attachments?.length||0)+" attachments)",url:"https://discord.com/channels/"+r.guild+"/"+CHANNEL+"/"+r.review_message};
        }
        if (res.status === 404) return {label:"Original message deleted or no longer available"};
        return {label:"Could not verify original message (HTTP "+res.status+")"};
    } catch {return {label:"Could not verify original message"};}
}
async function detail(e,g,id) {
    if (!id) return msg("Invalid submission ID.");
    const r = await q(e,"SELECT * FROM quota_sessions WHERE guild=? AND id=?",g,id).first();
    if (!r) return msg("Submission not found in this server.");
    const proof = await evidence(e,r);
    const components = [], buttons = [];
    if (r.status === "pending") buttons.push(btn("Approve","approve:"+id,3),btn("Deny","deny:"+id,4));
    if (r.status === "approved") buttons.push(btn("Revoke Approval","revoke:"+id,4));
    if (["pending","approved","denied","revoked"].includes(r.status)) buttons.push(btn("Remove Record","delete:"+id,4));
    if (buttons.length) components.push(row(...buttons));
    if (proof.url) components.push(row({type:2,style:5,label:"Open original evidence",url:proof.url}));
    components.push(row(btn("Refresh","reviewdetail:"+id),btn("Back","reviews:"+(statuses.includes(r.status)?r.status:"pending"))));
    const fields = [
        {name:"Member",value:"<@"+r.member+">",inline:true},
        {name:"Duration",value:duration((r.ended||Math.floor(Date.now()/1000))-r.started),inline:true},
        {name:"Status",value:r.status,inline:true},
        {name:"Evidence",value:proof.label},
    ];
    if (r.reviewer) fields.push({name:"Last reviewer",value:"<@"+r.reviewer+">",inline:true});
    if (r.reason) fields.push({name:"Review reason",value:String(r.reason).slice(0,1024)});
    return {embeds:[{title:"Quota submission #"+r.id,color:0x5865f2,description:String(r.description||"No contribution summary.").slice(0,1000),fields}],components,allowed_mentions:{parse:[]}};
}
async function decide(e,i,id,action,reason) {
    if (!id) return msg("Invalid submission ID.");
    const transition = {approve:["pending","approved"],deny:["pending","denied"],revoke:["approved","revoked"],delete:[null,"removed"]}[action];
    if (!transition) return msg("Unknown review action.");
    const [from,to] = transition;
    const predicates = from ? "status=?" : "status IN ('pending','approved','denied','revoked')";
    const args = [i.guild_id,id,...(from?[from]:[])];
    const at = Math.floor(Date.now()/1000);
    // Record the status transition and edit the quota in one atomic D1 batch.
    // Status, not audit delta, determines whether a submission earns hours.
    const audit = q(e,"INSERT INTO quota_audit(guild,member,actor,delta,action,reason,created) SELECT guild,member,?,0,?,?,? FROM quota_sessions WHERE guild=? AND id=? AND "+predicates,i.member.user.id,"submission "+action,"#"+id+": "+reason,at,...args);
    const update = q(e,"UPDATE quota_sessions SET status=?,reviewer=?,reviewed=?,reason=? WHERE guild=? AND id=? AND "+predicates,to,i.member.user.id,at,reason,...args);
    const results = await e.DB.batch([audit,update]);
    if (!results[1]?.meta?.changes) return msg("Submission already changed, or action not available. Refresh the list.");
    const r = await q(e,"SELECT * FROM quota_sessions WHERE guild=? AND id=?",i.guild_id,id).first();
    // D1 is authoritative. Missing or inaccessible Discord messages do not undo the decision.
    if (r?.review_message) {
        try {
            const res=await fetch(API+"/channels/"+CHANNEL+"/messages/"+r.review_message,{method:"PATCH",headers:{Authorization:"Bot "+e.DISCORD_BOT_TOKEN,"Content-Type":"application/json"},body:JSON.stringify({content:("Quota #"+id+" — "+to.toUpperCase()+" by <@"+i.member.user.id+">\nReason: "+reason).slice(0,2000),components:[],allowed_mentions:{parse:[]}})});
            if (!res.ok && res.status!==404) console.warn("Quota review message update HTTP",res.status);
        } catch (err) {console.warn("Quota review message update failed",err.message);}
    }
    return detail(e,i.guild_id,id);
}
export async function handleReview(e,i) {
    if (i.guild_id !== GUILD || !admin(i)) return msg("Administrator permission required.");
    const [,action,t,id] = actionOf(i);
    if (action === "pending" || action === "reviews") return list(e,i.guild_id,t);
    if (action === "reviewpick") return detail(e,i.guild_id,idFrom(i.data.values?.[0]));
    if (action === "reviewdetail") return detail(e,i.guild_id,idFrom(t));
    if (action === "reviewlookup" && i.type===5) return detail(e,i.guild_id,idFrom(formValue(i,"id")?.trim()));
    if (action === "approve" && i.type===3) return decide(e,i,idFrom(t),"approve","Administrator approved");
    if (action === "reviewdecision" && i.type===5 && ["deny","revoke","delete"].includes(t)) {
        const reason=String(formValue(i,"reason")||"").trim().slice(0,500);
        return reason ? decide(e,i,idFrom(id),t,reason) : msg("A reason is required.");
    }
    return msg("Open Review Submissions to continue.");
}
