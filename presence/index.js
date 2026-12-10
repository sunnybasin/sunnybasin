const {
    Client,
    GatewayIntentBits,
    ActivityType
} = require("discord.js");

const client = new Client({
    intents: [GatewayIntentBits.Guilds]
});

client.once("clientReady", () => {
    console.log(`Online as ${client.user.tag}`);

    client.user.setPresence({
        status: "online",
        activities: [
            {
                name: "sunnybasin.pp.ua",
                type: ActivityType.Watching
            }
        ]
    });
});

client.on("error", console.error);

client.login(process.env.DISCORD_BOT_TOKEN);
