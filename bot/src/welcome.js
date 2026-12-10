
// ==================================================
// WELCOME SYSTEM CONFIGURATION
// ==================================================

const CONFIG = {
    enabled: true,

    guildId: "1579631020938895372",

    welcomeChannelId: "1579643249667080242",

    introductionChannelId: "1579661898557947944",

    ignoreBots: true,

    mentionMember: true,

    showAvatar: true,

    showAccountCreation: true,

    embedColor: 0x5865F2,

    title: "Welcome!"
};

// ==================================================
// WELCOME SYSTEM
// ==================================================

export async function sendWelcome(env, member) {

    if (!CONFIG.enabled) return;

    if (member.guild_id !== CONFIG.guildId) return;

    if (!member.user) return;

    const user = member.user;

    if (CONFIG.ignoreBots && user.bot) return;

    // Calculate account creation date from Discord ID.

    const created = Number(
        (BigInt(user.id) >> 22n) +
        1420070400000n
    );

    const createdTimestamp = Math.floor(
        created / 1000
    );

    // Retrieve the member's Discord avatar.

    const avatar = user.avatar
        ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${user.avatar.startsWith("a_") ? "gif" : "png"}?size=256`
        : `https://cdn.discordapp.com/embed/avatars/${user.discriminator && user.discriminator !== "0" ? Number(user.discriminator) % 5 : Number((BigInt(user.id) >> 22n) % 6n)}.png`;

    // Create the welcome embed.

    const embed = {
        title: CONFIG.title,

        description:
            `New team member? Head to <#${CONFIG.introductionChannelId}> and create your introductory card!\n\n` +
            "Make sure to follow all sections of the agreement!",

        color: CONFIG.embedColor,

        fields: []
    };

    if (CONFIG.showAvatar) {
        embed.thumbnail = {
            url: avatar
        };
    }

    if (CONFIG.showAccountCreation) {
        embed.fields.push({
            name: "Account created",
            value: `<t:${createdTimestamp}:D>`,
            inline: false
        });
    }

    // Create the Discord message.

    const payload = {
        allowed_mentions: {
            parse: [],
            users: CONFIG.mentionMember
                ? [user.id]
                : []
        },

        embeds: [embed]
    };

    if (CONFIG.mentionMember) {
        payload.content = `<@${user.id}>`;
    }

    // Send the message to the welcome channel.

    const response = await fetch(
        `https://discord.com/api/v10/channels/${CONFIG.welcomeChannelId}/messages`,
        {
            method: "POST",

            headers: {
                Authorization:
                    `Bot ${env.DISCORD_BOT_TOKEN}`,

                "Content-Type":
                    "application/json"
            },

            body: JSON.stringify(payload)
        }
    );

    if (!response.ok) {
        throw new Error(
            `Welcome message failed: ${response.status} ${await response.text()}`
        );
    }

    console.log(
        "Welcome message sent:",
        user.id
    );
}
