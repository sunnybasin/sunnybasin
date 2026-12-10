
 // Send welcome messages without D1 or additional persistent storage.
export async function sendWelcome(env, member) {
    if (
        member.guild_id !== '1579631020938895372' ||
        !member.user ||
        member.user.bot
    ) return;

    const user = member.user;

    const created = Number(
        (BigInt(user.id) >> 22n) + 1420070400000n
    );

    const avatar = user.avatar
        ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${user.avatar.startsWith('a_') ? 'gif' : 'png'}?size=256`
        : `https://cdn.discordapp.com/embed/avatars/${user.discriminator && user.discriminator !== '0' ? Number(user.discriminator) % 5 : Number((BigInt(user.id) >> 22n) % 6n)}.png`;

    const response = await fetch(
        'https://discord.com/api/v10/channels/1579643249667080242/messages',
        {
            method: 'POST',
            headers: {
                Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                content: `<@${user.id}>`,
                allowed_mentions: {
                    parse: [],
                    users: [user.id]
                },
                embeds: [{
                    title: 'Welcome!',
                    description: 'New team member? Head to <#1579661898557947944> and create your introductory card!\n\nMake sure to follow all sections of the agreement!',
                    color: 0x5865F2,
                    thumbnail: {
                        url: avatar
                    },
                    fields: [{
                        name: 'Account created',
                        value: `<t:${Math.floor(created / 1000)}:D>`
                    }]
                }]
            })
        }
    );

    if (!response.ok) {
        throw new Error(
            `Welcome message failed: ${response.status} ${await response.text()}`
        );
    }

    console.log('Welcome message sent:', user.id);
}
