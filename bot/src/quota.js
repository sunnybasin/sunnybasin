import {
    isReviewAction,
    reviewModal,
    handleReview
} from "./quota-review.js";

const GUILD = "1579631020938895372";
const CHANNEL = "1581484002148352102";
const API = "https://discord.com/api/v10";

// ======================================================
// SLASH COMMANDS
// ======================================================

export const quotaCommands = [
    ["quotapanel", "Open your quota panel"],
    ["quotastatus", "View your quota status"],
    ["quotaadmin", "Manage member quotas"]
].map(([name, description]) => ({
    name,
    description,
    type: 1,
    dm_permission: false,

    ...(name === "quotaadmin"
        ? { default_member_permissions: "8" }
        : {})
}));

// ======================================================
// UTILITIES
// ======================================================

const q = (e, s, ...a) =>
    e.DB.prepare(s).bind(...a);

const now = () =>
    Math.floor(Date.now() / 1000);

const uid = i =>
    i.member.user.id;

const admin = i =>
    (BigInt(i.member.permissions || "0") & 8n) !== 0n;

const clip = (s, n = 1000) =>
    String(s ?? "").slice(0, n);

const duration = s => {
    s = Math.max(0, Math.floor(s || 0));

    return `${Math.floor(s / 3600)}h ${Math.floor(s % 3600 / 60)}m ${s % 60}s`;
};

const msg = content => ({
    content: clip(content, 2000),
    allowed_mentions: {
        parse: []
    }
});

const btn = (label, id, style = 2, disabled = false) => ({
    type: 2,
    label,
    custom_id: "quota:" + id,
    style,
    disabled
});

const row = (...components) => ({
    type: 1,
    components
});

const field = (name, value) => ({
    name,
    value: String(value),
    inline: true
});

const embed = (
    title,
    fields,
    components = [],
    description
) => ({
    embeds: [{
        title,
        color: 0x5865F2,
        fields,

        ...(description
            ? { description: clip(description, 4000) }
            : {})
    }],

    components,

    allowed_mentions: {
        parse: []
    }
});

const modal = (title, id, components) => ({
    type: 9,

    data: {
        title,
        custom_id: "quota:" + id,
        components
    }
});

const input = (
    label,
    id,
    style = 1,
    max = 500
) => ({
    type: 18,
    label,

    component: {
        type: 4,
        custom_id: id,
        style,
        required: true,
        max_length: max
    }
});

const values = i =>
    Object.fromEntries(
        (i.data.components || [])
            .flatMap(r =>
                r.component
                    ? [r.component]
                    : r.components || []
            )
            .map(c => [
                c.custom_id,
                c.value ?? c.values
            ])
    );

// ======================================================
// DISCORD API
// ======================================================

async function request(e, path, method, body) {
    const multipart = body instanceof FormData;

    const r = await fetch(API + path, {
        method,

        headers: {
            Authorization: `Bot ${e.DISCORD_BOT_TOKEN}`,

            ...(multipart
                ? {}
                : { "Content-Type": "application/json" })
        },

        body: multipart
            ? body
            : JSON.stringify(body)
    });

    if (!r.ok) {
        throw Error(
            `Discord API ${r.status}: ${clip(await r.text(), 300)}`
        );
    }

    return r.status === 204
        ? null
        : r.json();
}

export function isQuota(i) {
    return (
        i.type === 2 &&
        quotaCommands.some(c => c.name === i.data?.name)
    ) || (
        [3, 5].includes(i.type) &&
        String(i.data?.custom_id || "").startsWith("quota:")
    );
}

// ======================================================
// SESSION DATABASE
// ======================================================

const open = (e, g, u) =>
    q(
        e,
        `SELECT *
         FROM quota_sessions
         WHERE guild=?
         AND member=?
         AND status IN ('active','stopped','submitting')
         ORDER BY id DESC
         LIMIT 1`,
        g,
        u
    ).first();

async function totals(e, g, u) {
    return q(
        e,
        `SELECT
            MAX(
                0,
                COALESCE(
                    (
                        SELECT SUM(ended-started)
                        FROM quota_sessions
                        WHERE guild=?
                        AND member=?
                        AND status='approved'
                    ),
                    0
                )
                +
                COALESCE(
                    (
                        SELECT SUM(delta)
                        FROM quota_audit
                        WHERE guild=?
                        AND member=?
                    ),
                    0
                )
            ) approved,

            COALESCE(
                (
                    SELECT SUM(ended-started)
                    FROM quota_sessions
                    WHERE guild=?
                    AND member=?
                    AND status='pending'
                ),
                0
            ) pending`,
        g,
        u,
        g,
        u,
        g,
        u
    ).first();
}

// ======================================================
// MEMBER PANEL
// ======================================================

async function panel(e, g, u, buttons = true) {
    const [a, t] = await Promise.all([
        open(e, g, u),
        totals(e, g, u)
    ]);

    return embed(
        buttons ? "Quota Panel" : "Quota Status",

        [
            field(
                "Session status",
                a?.status || "Inactive"
            ),

            field(
                "Current duration",
                duration(
                    a
                        ? (a.ended || now()) - a.started
                        : 0
                )
            ),

            field(
                "Lifetime quota",
                duration(t.approved)
            ),

            field(
                "Pending quota",
                duration(t.pending)
            )
        ],

        buttons
            ? [
                row(
                    btn(
                        "Start Session",
                        "start",
                        3,
                        !!a
                    ),

                    btn(
                        "End Session",
                        "end",
                        4,
                        !a || a.status === "submitting"
                    )
                ),

                row(
                    btn("Quota History", "history"),
                    btn("Leaderboard", "leaderboard"),
                    btn("Refresh", "panel")
                )
            ]
            : []
    );
}

// ======================================================
// ADMINISTRATOR PANEL
// ======================================================

async function dashboard(e, g, target = "") {
    const t = await q(
        e,
        `SELECT
            COUNT(DISTINCT member) members,
            SUM(status='pending') pending,
            SUM(status='active') active
         FROM quota_sessions
         WHERE guild=?`,
        g
    ).first();

    const l = await leaderboard(e, g, 100000);

    return embed(
        "Quota Administration",

        [
            field(
                "Pending submissions",
                t.pending || 0
            ),

            field(
                "Active sessions",
                t.active || 0
            ),

            field(
                "Total approved quota",
                duration(
                    l.reduce(
                        (s, r) => s + r.total,
                        0
                    )
                )
            ),

            field(
                "Participating members",
                t.members || 0
            )
        ],

        [
            row({
                type: 5,
                custom_id: "quota:select",
                placeholder: "Select a member",
                min_values: 1,
                max_values: 1
            }),

            row(
                btn(
                    "Review Submissions",
                    "pending",
                    1
                ),

                btn(
                    "View Member Quota",
                    "view:" + target,
                    1,
                    !target
                ),

                btn(
                    "Active Sessions",
                    "active"
                )
            ),

            row(
                btn(
                    "Add Quota",
                    "add:" + target,
                    3,
                    !target
                ),

                btn(
                    "Remove Quota",
                    "remove:" + target,
                    4,
                    !target
                ),

                btn(
                    "Force End Session",
                    "force:" + target,
                    2,
                    !target
                )
            ),

            row(
                btn("Audit Logs", "audit"),

                btn(
                    "Leaderboard",
                    "leaderboard"
                ),

                btn(
                    "Reset Member Quota",
                    "reset:" + target,
                    4,
                    !target
                ),

                btn(
                    "Refresh",
                    "admin:" + target
                )
            )
        ],

        target
            ? `Selected: <@${target}>`
            : undefined
    );
}

// ======================================================
// LEADERBOARD
// ======================================================

async function leaderboard(e, g, limit = 20) {
    const result = await q(
        e,
        `WITH entries AS (
            SELECT
                member,
                ended-started delta
            FROM quota_sessions
            WHERE guild=?
            AND status='approved'

            UNION ALL

            SELECT
                member,
                delta
            FROM quota_audit
            WHERE guild=?
        )

        SELECT
            member,
            MAX(0,SUM(delta)) total
        FROM entries
        GROUP BY member
        ORDER BY total DESC
        LIMIT ?`,
        g,
        g,
        limit
    ).all();

    return result.results;
}

// ======================================================
// EVIDENCE SUBMISSION
// ======================================================

async function submit(e, i, id) {
    const g = i.guild_id;
    const u = uid(i);
    const v = values(i);

    const description = clip(v.work).trim();
    const ids = v.proof || [];

    if (
        !description ||
        !Array.isArray(ids) ||
        ids.length < 1 ||
        ids.length > 5
    ) {
        return msg(
            "Provide a brief summary and 1–5 attachments. Reopen End Session to retry."
        );
    }

    const attachments = ids.map(
        x => i.data.resolved?.attachments?.[x]
    );

    const maxSize = 8 * 1024 * 1024;

    if (
        attachments.some(
            a => !a || a.size > maxSize
        ) ||
        attachments.reduce(
            (s, a) => s + a.size,
            0
        ) > maxSize
    ) {
        return msg(
            "Attachments must total no more than 8 MiB. Reopen End Session to retry."
        );
    }

    const r = await q(
        e,
        `UPDATE quota_sessions
         SET status='submitting',
             description=?
         WHERE guild=?
         AND member=?
         AND id=?
         AND status='stopped'
         RETURNING *`,
        description,
        g,
        u,
        id
    ).first();

    if (!r) {
        return msg(
            "Session already submitted or unavailable."
        );
    }

    let posted;

    try {
        const form = new FormData();

        form.append(
            "payload_json",
            JSON.stringify({
                embeds: [{
                    title: `Quota submission #${id}`,
                    description,
                    color: 0x5865F2,

                    fields: [
                        field(
                            "Member",
                            `<@${u}>`
                        ),

                        field(
                            "Duration",
                            duration(r.ended - r.started)
                        ),

                        field(
                            "Started",
                            `<t:${r.started}:f>`
                        ),

                        field(
                            "Ended",
                            `<t:${r.ended}:f>`
                        )
                    ]
                }],

                allowed_mentions: {
                    parse: []
                }
            })
        );

        for (const [j, a] of attachments.entries()) {
            const url = new URL(a.url);

            if (
                url.protocol !== "https:" ||
                ![
                    "cdn.discordapp.com",
                    "media.discordapp.net"
                ].includes(url.hostname)
            ) {
                throw Error("Invalid attachment URL");
            }

            // Cloudflare-compatible attachment download.

            const response = await fetch(url, {
                redirect: "manual"
            });

            if (!response.ok) {
                throw Error(
                    "Attachment download failed"
                );
            }

            const blob = await response.blob();

            if (blob.size > maxSize) {
                throw Error("Attachment too large");
            }

            form.append(
                `files[${j}]`,
                blob,
                clip(a.filename, 200) || "proof"
            );
        }

        posted = await request(
            e,
            `/channels/${CHANNEL}/messages`,
            "POST",
            form
        );

    } catch (err) {
        await q(
            e,
            `UPDATE quota_sessions
             SET status='stopped'
             WHERE id=?
             AND status='submitting'`,
            id
        ).run();

        throw err;
    }

    await q(
        e,
        `UPDATE quota_sessions
         SET status='pending',
             review_message=?
         WHERE id=?
         AND status='submitting'`,
        posted.id,
        id
    ).run();

    try {
        await request(
            e,
            `/channels/${CHANNEL}/messages/${posted.id}`,
            "PATCH",

            {
                components: [
                    row(
                        btn(
                            "Approve",
                            "approve:" + id,
                            3
                        ),

                        btn(
                            "Deny",
                            "deny:" + id,
                            4
                        )
                    )
                ]
            }
        );

    } catch (err) {
        console.error(err);
    }

    return msg(
        `Quota #${id} submitted. Duration: ${duration(r.ended - r.started)}.`
    );
}

// ======================================================
// QUOTA COMMAND HANDLER
// ======================================================

async function run(e, i) {

    // Handle the new database-backed submission review.
    // Includes deleted-message submissions.

    if (isReviewAction(i)) {
        return handleReview(e, i);
    }

    const g = i.guild_id;
    const u = uid(i);

    const [_, a, t] = String(
        i.data.custom_id || ""
    ).split(":");

    const n = i.data.name;

    if (g !== GUILD) {
        return msg("Quota is not enabled here.");
    }

    const privileged = [
        "admin",
        "select",
        "pending",
        "view",
        "add",
        "remove",
        "force",
        "audit",
        "reset",
        "adjust",
        "confirmreset",
        "approve",
        "deny",
        "active"
    ];

    if (
        (
            n === "quotaadmin" ||
            privileged.includes(a)
        ) &&
        !admin(i)
    ) {
        return msg(
            "Administrator permission required."
        );
    }

    // Member panel.

    if (n === "quotapanel" || a === "panel") {
        return panel(e, g, u);
    }

    if (n === "quotastatus") {
        return panel(e, g, u, false);
    }

    // Administrator panel.

    if (
        n === "quotaadmin" ||
        a === "admin" ||
        a === "select"
    ) {
        return dashboard(
            e,
            g,
            a === "select"
                ? i.data.values[0]
                : t
        );
    }

    // Start session.

    if (a === "start") {
        await q(
            e,
            `INSERT INTO quota_sessions(
                guild,
                member,
                started
            )

            SELECT ?,?,?

            WHERE NOT EXISTS(
                SELECT 1
                FROM quota_sessions
                WHERE guild=?
                AND member=?
                AND status IN (
                    'active',
                    'stopped',
                    'submitting'
                )
            )

            ON CONFLICT DO NOTHING`,
            g,
            u,
            now(),
            g,
            u
        ).run();

        return panel(e, g, u);
    }

    // Submit evidence.

    if (a === "submit") {
        return submit(e, i, Number(t));
    }

    // View another member's quota.

    if (a === "view") {
        return panel(e, g, t, false);
    }

    // Force end a member's session.

    if (a === "force") {
        await q(
            e,
            `UPDATE quota_sessions
             SET ended=?,
                 status='stopped'
             WHERE guild=?
             AND member=?
             AND status='active'`,
            now(),
            g,
            t
        ).run();

        await q(
            e,
            `INSERT INTO quota_audit(
                guild,
                member,
                actor,
                delta,
                action,
                reason,
                created
            ) VALUES(?,?,?,?,?,?,?)`,
            g,
            t,
            u,
            0,
            "force end",
            "Administrator force end",
            now()
        ).run();

        return msg(
            "Session stopped. Member must submit evidence."
        );
    }

    // Manual quota adjustments and resets.

    if (
        a === "adjust" ||
        a === "confirmreset"
    ) {
        const v = values(i);

        const [target, mode] = t.split(",");

        const current = await totals(
            e,
            g,
            target
        );

        let delta = mode === "reset"
            ? -current.approved
            : Math.round(
                Number(v.hours) * 3600
            ) * (
                mode === "remove" ? -1 : 1
            );

        if (
            !Number.isSafeInteger(delta) ||
            Math.abs(delta) > 360000000 ||
            (
                mode !== "reset" &&
                (
                    !Number(v.hours) ||
                    Number(v.hours) < 0
                )
            ) ||
            !String(v.reason || "").trim()
        ) {
            return msg("Invalid hours or reason.");
        }

        if (delta < 0) {
            delta = Math.max(
                delta,
                -current.approved
            );
        }

        await q(
            e,
            `INSERT INTO quota_audit(
                guild,
                member,
                actor,
                delta,
                action,
                reason,
                created
            ) VALUES(?,?,?,?,?,?,?)`,
            g,
            target,
            u,
            delta,
            mode,
            clip(v.reason, 500),
            now()
        ).run();

        return msg(
            `Quota updated for <@${target}>.`
        );
    }

    // Leaderboard.

    if (a === "leaderboard") {
        const l = await leaderboard(e, g);

        return msg(
            l.map(
                (r, j) =>
                    `${j + 1}. <@${r.member}> — ${duration(r.total)}`
            ).join("\n") || "No approved quota."
        );
    }

    // Session history and audit logs.

    if (
        a === "history" ||
        a === "active" ||
        a === "pending" ||
        a === "audit"
    ) {
        let rows;

        if (a === "audit") {
            rows = (
                await q(
                    e,
                    `SELECT *
                     FROM quota_audit
                     WHERE guild=?
                     ORDER BY id DESC
                     LIMIT 15`,
                    g
                ).all()
            ).results;

            return msg(
                rows.map(
                    r =>
                        `${r.action} | <@${r.member}> | ${r.delta < 0 ? "-" : "+"}${duration(Math.abs(r.delta))} | ${r.reason} | <@${r.actor}>`
                ).join("\n") || "No audit entries."
            );
        }

        rows = (
            await (
                a === "history"

                    ? q(
                        e,
                        `SELECT *
                         FROM quota_sessions
                         WHERE guild=?
                         AND member=?
                         ORDER BY id DESC
                         LIMIT 15`,
                        g,
                        u
                    )

                    : q(
                        e,
                        `SELECT *
                         FROM quota_sessions
                         WHERE guild=?
                         AND status=?
                         ORDER BY id DESC
                         LIMIT 15`,
                        g,
                        a
                    )

            ).all()
        ).results;

        return msg(
            rows.map(
                r =>
                    `#${r.id} <@${r.member}> | ${r.status} | ${duration((r.ended || now()) - r.started)}${
                        a === "pending" &&
                        r.review_message
                            ? ` | https://discord.com/channels/${g}/${CHANNEL}/${r.review_message}`
                            : ""
                    }`
            ).join("\n") || "No sessions."
        );
    }

    return msg("Unknown quota action.");
}

// ======================================================
// DISCORD INTERACTION HANDLER
// ======================================================

export async function handleQuota(e, i, ctx) {

    // New submission review modals.

    const rm = reviewModal(i);

    if (rm) {
        return Response.json(rm);
    }

    const g = i.guild_id;
    const u = uid(i);

    const [_, a, t] = String(
        i.data.custom_id || ""
    ).split(":");

    // Require the configured server.

    if (g !== GUILD) {
        return Response.json({
            type: 4,

            data: {
                ...msg("Quota is not enabled here."),
                flags: 64
            }
        });
    }

    // ==================================================
    // END SESSION MODAL
    // ==================================================

    if (i.type === 3 && a === "end") {
        try {
            const r = await q(
                e,
                `UPDATE quota_sessions
                 SET ended=?,
                     status='stopped'
                 WHERE guild=?
                 AND member=?
                 AND status='active'
                 RETURNING *`,
                now(),
                g,
                u
            ).first() || await open(e, g, u);

            if (!r || r.status !== "stopped") {
                throw Error(
                    "No session ready to end."
                );
            }

            return Response.json(
                modal(
                    "End Session",
                    "submit:" + r.id,

                    [
                        input(
                            "Briefly list what you did",
                            "work",
                            2,
                            1000
                        ),

                        {
                            type: 18,
                            label: "Evidence attachments",

                            component: {
                                type: 19,
                                custom_id: "proof",
                                min_values: 1,
                                max_values: 5,
                                required: true
                            }
                        }
                    ]
                )
            );

        } catch (err) {
            return Response.json({
                type: 4,

                data: {
                    ...msg(err.message),
                    flags: 64
                }
            });
        }
    }

    // ==================================================
    // ADMINISTRATOR ADJUSTMENT MODALS
    // ==================================================

    if (
        i.type === 3 &&
        ["add", "remove", "reset"].includes(a)
    ) {
        if (
            !admin(i) ||
            !/^\d{17,20}$/.test(t || "")
        ) {
            return Response.json({
                type: 4,

                data: {
                    ...msg(
                        "Administrator permission and member selection required."
                    ),

                    flags: 64
                }
            });
        }

        return Response.json(
            modal(
                a === "reset"
                    ? "Confirm quota reset"
                    : a === "add"
                        ? "Add quota"
                        : "Remove quota",

                "adjust:" + t + "," + a,

                [
                    ...(
                        a === "reset"
                            ? []
                            : [
                                input(
                                    "Hours (decimal allowed)",
                                    "hours",
                                    1,
                                    12
                                )
                            ]
                    ),

                    input(
                        a === "reset"
                            ? "Reason — submitting confirms reset"
                            : "Reason",

                        "reason",
                        2,
                        500
                    )
                ]
            )
        );
    }

    // ==================================================
    // DEFERRED INTERACTION RESPONSE
    // ==================================================

    ctx.waitUntil(
        (async () => {
            let result;

            try {
                result = await run(e, i);

            } catch (err) {
                console.error("Quota", err);

                result = msg(err.message);
            }

            const r = await fetch(
                `${API}/webhooks/${i.application_id}/${i.token}/messages/@original`,

                {
                    method: "PATCH",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify(result)
                }
            );

            if (!r.ok) {
                console.error(
                    "Quota response",
                    r.status,
                    await r.text()
                );
            }
        })()
    );

    return Response.json({
        type: 5,

        data: {
            flags: 64
        }
    });
}