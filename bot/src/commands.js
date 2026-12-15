import { quotaCommands } from "./quota.js";
const opt=(name,description,type=3,required=true)=>({name,description,type,required});
const sub=(name,description,options=[])=>({name,description,type:1,options});
const cmd=(name,description,options=[],admin=false)=>({name,description,options,dm_permission:false,...(admin?{default_member_permissions:'32'}:{})});
const user=opt('user','Discord member',6), channel=opt('channel','Destination channel',7), message=opt('message','Message'), id=opt('id','Record ID',4), time=opt('time','ISO date and time with timezone');
export const commands=[cmd('dm','Send a message or screenshots to selected server members',[user,opt('message','Message (optional if attaching a file)',3,false),...Array.from({length:9},(_,j)=>opt('user'+(j+2),'Additional recipient '+(j+2),6,false)),...Array.from({length:5},(_,j)=>opt(j===0?'attachment':'attachment'+(j+1),'Screenshot or file '+(j+1),11,false))],true),cmd('send','Send a channel message',[channel,message],true),cmd('say','Speak as the bot',[message],true),cmd('embed','Send an embed',[opt('title','Embed title'),message],true),cmd('cat','Random cat picture'),cmd('roblox','Roblox profile',[opt('username','Roblox username')]),cmd('loa','Leave of absence',[sub('request','Request leave',[opt('reason','Reason'),time]),sub('approve','Approve request',[id]),sub('deny','Deny request',[id]),sub('end','End leave',[id]),sub('list','List leave requests')]),cmd('event','Discord scheduled events',[sub('create','Create external event',[opt('name','Event name'),opt('location','Location'),time,opt('end','End ISO date and time')]),sub('edit','Rename event',[opt('event_id','Discord event ID'),opt('name','New name')]),sub('delete','Delete event',[opt('event_id','Discord event ID')]),sub('list','List events')],true),cmd('schedule','Scheduled messages',[sub('create','Schedule message',[channel,message,time]),sub('delete','Cancel message',[id]),sub('list','List messages')],true)];

export const rsvpCommands=[
  {
    // Visible to everyone so allowed roles can use it; the Worker itself
    // refuses anyone who isn't an admin or an allowed role.
    name: "rsvp_create",
    description: "Create an RSVP with a signup button, role, and private channel",
    type: 1,
    options: [
      {
        type: 7, // CHANNEL
        name: "channel_category",
        description: "Discord category to create the private RSVP channel in",
        required: true,
        channel_types: [4], // category channels only
      },
      {
        type: 11, // ATTACHMENT
        name: "image",
        description: "Optional image for the RSVP post (PNG, JPG, GIF, or WebP, up to 8 MB)",
        required: false,
      },
    ],
  },
  {
    name: "rsvp_edit",
    description: "Edit an RSVP's name, category, description, or image",
    type: 1,
    options: [
      { type: 8, name: "role", description: "The RSVP's role", required: true },
      {
        type: 11, // ATTACHMENT
        name: "image",
        description: "Optional new image (replaces the old one)",
        required: false,
      },
      {
        type: 5, // BOOLEAN
        name: "remove_image",
        description: "Remove the RSVP's image",
        required: false,
      },
    ],
  },
  {
    name: "rsvp_delete",
    description: "Delete an RSVP, its private channel, and its role",
    type: 1,
    options: [{ type: 8, name: "role", description: "The RSVP's role", required: true }],
  },
  {
    // Same as /rsvp_create: visible to everyone, the Worker enforces who may use it.
    name: "announce",
    description: "Post an announcement and choose who to ping",
    type: 1,
  },
  {
    name: "rsvp_roles",
    description: "Choose which roles can create RSVPs (admins only)",
    type: 1,
    default_member_permissions: "8", // hidden from non-administrators
    options: [
      {
        type: 1, // subcommand
        name: "add",
        description: "Let a role create RSVPs",
        options: [{ type: 8, name: "role", description: "Role to allow", required: true }],
      },
      {
        type: 1,
        name: "remove",
        description: "Stop a role from creating RSVPs",
        options: [{ type: 8, name: "role", description: "Role to remove", required: true }],
      },
      { type: 1, name: "list", description: "Show which roles can create RSVPs" },
    ],
  },
];
export const extraCommands=[{"name": "create_event", "description": "Create a server event (opens a popup form) - admins only", "type": 1, "options": [{"name": "ping_everyone", "description": "Ping @everyone in the announcement and day-of reminder (default: no)", "type": 5}]}, {"name": "edit_event", "description": "Edit an existing server event (opens a popup form) - admins only", "type": 1, "options": [{"name": "name", "description": "The exact current name of the event to edit", "type": 3, "required": true}, {"name": "ping_everyone", "description": "Ping @everyone in the update announcement (default: no)", "type": 5}]}, {"name": "delete_event", "description": "Delete a server event - admins only", "type": 1, "options": [{"name": "name", "description": "The exact name of the event to delete", "type": 3, "required": true}]}, {"name": "dm_history", "description": "View recent individual DM logs - admins only", "type": 1, "options": [{"name": "count", "description": "How many logs to show (default 10, max 25)", "type": 4, "min_value": 1, "max_value": 25}]}, {"name": "admin_help", "description": "DM every admin the how-to-use guide for admin commands - admins only", "type": 1}, {"name": "notify_admins", "description": "DM every admin a custom update message - admins only", "type": 1, "options": [{"name": "message", "description": "The message to send to every admin", "type": 3, "required": true}]}, {"name": "notify_history", "description": "Show the last several /notify_admins messages - admins only", "type": 1, "options": [{"name": "count", "description": "How many to show (default 10, max 25)", "type": 4}]}, {"name": "talk", "description": "Post a message to a channel of your choice via a popup - admins only", "type": 1, "options": [{"name": "channel", "description": "Which channel to post the message in", "type": 7, "required": true}]}];
for(let j=extraCommands.length-1;j>=0;j--)if(['dm_history','notify_history'].includes(extraCommands[j].name))extraCommands.splice(j,1);
commands.push(...rsvpCommands.map(c=>({...c,dm_permission:false})),...extraCommands.map(c=>({...c,dm_permission:false,default_member_permissions:"32"})));

for(const c of extraCommands){if(c.options)c.options=c.options.filter(o=>o.name!=='ping_everyone');}

commands.push(...quotaCommands);
