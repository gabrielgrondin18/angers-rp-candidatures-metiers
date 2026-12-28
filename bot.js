// Bot candidatures métiers — Angers RP [WL]
// Panneau dans le salon « recrutement métiers » (cherché par nom, créé s'il n'existe pas).
// Configuration (métiers, places, ouvert/fermé, rôles autorisés) réservée à Gabriel seul :
// OWNER_ID (son identifiant Discord) ou propriétaire du serveur. Aucun rôle staff/admin ne suffit.
// Les rôles autorisés de chaque métier voient ses tickets et peuvent accepter/refuser/fermer.
import express from 'express';
import fs from 'node:fs';
import {
  Client, GatewayIntentBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  ModalBuilder, TextInputBuilder, TextInputStyle, PermissionFlagsBits, ChannelType,
  REST, Routes, SlashCommandBuilder, MessageFlags, RoleSelectMenuBuilder, StringSelectMenuBuilder,
} from 'discord.js';

const {
  DISCORD_TOKEN, CLIENT_ID, GUILD_ID, OWNER_ID,
  PANEL_CHANNEL_ID, TICKET_CATEGORY_ID, LOG_CHANNEL_ID, PORT = 3000,
} = process.env; const PANEL_ID = PANEL_CHANNEL_ID || '1548676040187187294';

const app = express();
app.get('/', (_req, res) => res.send('Bot candidatures métiers Angers RP : OK'));
app.listen(PORT, () => console.log(`Serveur web sur le port ${PORT}`));

const DATA_FILE = 'data.json';
let data = { jobs: [], panelChannelId: null, mainPanelMessageId: null };
try { data = { ...data, ...JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) }; } catch {}
const save = () => fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
const pending = new Map(); const pendingJobs = new Map();

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages] });
const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'metier';
const jobById = (id) => data.jobs.find((j) => j.id === id); const roleSelectRow = (customId) => new ActionRowBuilder().addComponents(new RoleSelectMenuBuilder().setCustomId(customId).setPlaceholder('Cocher les rôles autorisés (max 5)').setMinValues(0).setMaxValues(5)); const sortedRoles = (guild) => [...guild.roles.cache.values()].filter((r) => r.id !== guild.id).sort((a, b) => a.name.localeCompare(b.name, 'fr')); const rolePickerText = (guild, p) => '👥 Coche les rôles autorisés (jusqu’à 5 au total) — utilise ◀ ▶ pour voir TOUS les rôles du serveur (Police, Gendarmerie, Directeur…). Page ' + (p.page + 1) + '. Sélectionnés : ' + (p.selected.length ? p.selected.map((id) => guild.roles.cache.get(id)?.name || id).join(', ') : 'aucun') + '. Quand c’est bon, clique ✅ Valider les rôles.'; const rolePickerRows = (guild, p) => { const roles = sortedRoles(guild); const pages = Math.max(1, Math.ceil(roles.length / 25)); p.page = Math.max(0, Math.min(p.page, pages - 1)); const chunk = roles.slice(p.page * 25, p.page * 25 + 25); const outside = p.selected.filter((id) => !chunk.some((r) => r.id === id)).length; const menu = new StringSelectMenuBuilder().setCustomId('roles-page').setPlaceholder(('Rôles : ' + (chunk[0]?.name || '') + ' → ' + (chunk[chunk.length - 1]?.name || '') + ' (page ' + (p.page + 1) + '/' + pages + ')').slice(0, 150)).setMinValues(0).setMaxValues(Math.max(1, Math.min(chunk.length, 5 - outside))).addOptions(chunk.map((r) => ({ label: r.name.slice(0, 100), value: r.id, default: p.selected.includes(r.id) }))); return [new ActionRowBuilder().addComponents(menu), new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('roles-prev').setLabel('◀ Rôles précédents').setStyle(ButtonStyle.Secondary).setDisabled(p.page === 0), new ButtonBuilder().setCustomId('roles-next').setLabel('Rôles suivants ▶').setStyle(ButtonStyle.Secondary).setDisabled(p.page >= pages - 1), new ButtonBuilder().setCustomId('roles-validate').setLabel('✅ Valider les rôles').setStyle(ButtonStyle.Success), new ButtonBuilder().setCustomId('roles-clear').setLabel('Tout décocher').setStyle(ButtonStyle.Danger))]; }; const rolesText = (ids) => ids.length ? ids.map((r) => `<@&${r}>`).join(', ') : 'aucun rôle (Gabriel uniquement)';
const isGabriel = (i) => i.user.id === OWNER_ID || i.user.id === i.guild?.ownerId || i.member?.roles?.cache?.some((r) => slug(r.name).includes('equipe-de-fondation') || slug(r.name).includes('directeur-de-projet'));
const canRespond = (i, job) => isGabriel(i)
  || i.memberPermissions?.has(PermissionFlagsBits.Administrator)
  || job.roleIds.some((r) => i.member?.roles?.cache?.has(r));
const refuseConfig = (i) => i.reply({
  content: '⛔ Seul Gabriel peut gérer la configuration (métiers, places, ouvert/fermé, rôles autorisés).',
  flags: MessageFlags.Ephemeral,
});
const statsText = (j) => `📥 Reçues : **${j.stats.received}** · ✅ Acceptées : **${j.stats.accepted}** · ❌ Refusées : **${j.stats.refused}** · 🔒 Tickets fermés : **${j.stats.closed}** · 🎟️ Places restantes : **${j.places}**`;

function jobEmbed(j) {
  const open = j.open && j.places > 0;
  return new EmbedBuilder()
    .setTitle(`💼 Recrutement — ${j.name}`)
    .setColor(open ? 0x2ecc71 : 0xe74c3c)
    .setDescription(open
      ? `🟢 **Candidatures ouvertes** — clique sur **Postuler** !\n🎟️ Places restantes : **${j.places}**`
      : `🔴 **Candidatures fermées**${j.places <= 0 ? ' (plus de places)' : ''}.`)
    .addFields({ name: '👥 Rôles qui donnent les réponses', value: j.roleIds.length ? j.roleIds.map((r) => `<@&${r}>`).join(' ') : 'Gabriel uniquement (à régler avec le bouton Rôles)' })
    .setFooter({ text: 'Angers RP [WL] — Recrutement métiers' });
}
function jobRow(j) {
  const open = j.open && j.places > 0;
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`apply:${j.id}`).setLabel('📝 Postuler').setStyle(ButtonStyle.Success).setDisabled(!open),
    new ButtonBuilder().setCustomId(`toggle:${j.id}`).setLabel(j.open ? '🔴 Fermer' : '🟢 Ouvrir').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`places:${j.id}`).setLabel('🎟️ Places').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`roles:${j.id}`).setLabel('👥 Rôles').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`stats:${j.id}`).setLabel('📊 Stats').setStyle(ButtonStyle.Secondary),
  );
}
async function panelChannel(guild) {
  if (PANEL_ID) { const c = await guild.channels.fetch(PANEL_ID).catch(() => null); if (c && c.type === ChannelType.GuildForum) { const active = await c.threads.fetchActive().catch(() => null); let t = active?.threads.find((x) => x.name.includes('Recrutement métiers')); if (!t) { const arch = await c.threads.fetchArchived().catch(() => null); t = arch?.threads.find((x) => x.name.includes('Recrutement métiers')); if (t) await t.setArchived(false).catch(() => {}); } if (!t) t = await c.threads.create({ name: '💼 Recrutement métiers', message: { content: '💼 Panneau des candidatures métiers — les métiers sont publiés ci-dessous.' } }); await t.pin?.().catch(() => {}); await t.setPinned?.(true).catch(() => {}); return t; } if (c) return c; }
  if (data.panelChannelId) { const c = await guild.channels.fetch(data.panelChannelId).catch(() => null); if (c) return c; }
  let c = guild.channels.cache.find((ch) => ch.type === ChannelType.GuildText
    && slug(ch.name).includes('recrutement') && slug(ch.name).includes('metier'));
  if (!c) c = await guild.channels.create({ name: 'recrutement-metiers', topic: 'Candidatures métiers — Angers RP [WL]' });
  data.panelChannelId = c.id; save();
  return c;
}
async function jobChannel(guild, j) { const forum = await guild.channels.fetch(PANEL_ID).catch(() => null); if (!forum || forum.type !== ChannelType.GuildForum) return null; if (j.threadId) { const t = await guild.channels.fetch(j.threadId).catch(() => null); if (t) { if (t.archived) await t.setArchived(false).catch(() => {}); return t; } } const active = await forum.threads.fetchActive().catch(() => null); let t = active?.threads.find((x) => slug(x.name) === slug('💼 ' + j.name) || slug(x.name).includes(slug(j.name))); if (!t) { const arch = await forum.threads.fetchArchived().catch(() => null); t = arch?.threads.find((x) => slug(x.name).includes(slug(j.name))); if (t) await t.setArchived(false).catch(() => {}); } if (!t) { t = await forum.threads.create({ name: ('💼 ' + j.name).slice(0, 100), message: { content: '💼 **' + j.name + '** — clique sur Postuler ci-dessous.', embeds: [jobEmbed(j)], components: [jobRow(j)] } }); j.panelMessageId = t.id; } j.threadId = t.id; return t; } async function refreshJobPanel(guild, j) { const ch2 = await jobChannel(guild, j).catch((e) => { console.error('Post métier :', e.message); return null; }); if (ch2) { const payload2 = { embeds: [jobEmbed(j)], components: [jobRow(j)] }; const recent = await ch2.messages.fetch({ limit: 20 }).catch(() => null); const existing = recent?.find((m) => m.author.id === client.user.id && m.embeds[0]?.title?.includes(j.name)); if (existing) { await existing.edit(payload2); j.panelMessageId = existing.id; j.threadId = ch2.id; save(); return; } if (j.panelMessageId) { const m = await ch2.messages.fetch(j.panelMessageId).catch(() => null); if (m) { await m.edit(payload2); save(); return; } } const m = await ch2.send(payload2); j.panelMessageId = m.id; j.threadId = ch2.id; save(); return; }
  const ch = await panelChannel(guild);
  const payload = { embeds: [jobEmbed(j)], components: [jobRow(j)] };
  if (j.panelMessageId) {
    const m = await ch.messages.fetch(j.panelMessageId).catch(() => null);
    if (m) { await m.edit(payload); return; }
  }
  const m = await ch.send(payload);
  j.panelMessageId = m.id; save();
}
async function restoreJobs(guild) { try { const target = await panelChannel(guild); const forum = await guild.channels.fetch(PANEL_ID).catch(() => null); let threadChans = []; if (forum?.type === ChannelType.GuildForum) { const a = await forum.threads.fetchActive().catch(() => null); const ar = await forum.threads.fetchArchived().catch(() => null); threadChans = [...(a?.threads.values() || []), ...(ar?.threads.values() || [])]; } const chans = [target, ...threadChans.filter((c) => c.id !== target.id), ...guild.channels.cache.filter((c) => c.type === ChannelType.GuildText && c.id !== target.id && slug(c.name).includes('recrutement')).values()]; for (const ch of chans) { const msgs = await ch.messages.fetch({ limit: 100 }).catch(() => null); if (!msgs) continue; for (const m of msgs.values()) { if (m.author.id !== client.user.id) continue; const e = m.embeds[0]; if (!e?.title) continue; if (e.title.startsWith('💼 Recrutement métiers')) { if (ch.id === target.id && !data.mainPanelMessageId) data.mainPanelMessageId = m.id; continue; } const match = e.title.match(/^💼 Recrutement — (.+)$/); if (!match) continue; const name = match[1].trim(); const ex = data.jobs.find((j) => j.name.toLowerCase() === name.toLowerCase()); if (ex) { if (ch.parentId === PANEL_ID && ch.id !== target.id) { ex.panelMessageId = m.id; ex.threadId = ch.id; } else if (ch.id === target.id && !ex.panelMessageId) ex.panelMessageId = m.id; continue; } const desc = e.description || ''; const places = parseInt(desc.match(/Places restantes : \*\*(\d+)\*\*/)?.[1] || '0', 10); const roleField = e.fields?.find((f) => f.name.includes('Rôles'))?.value || ''; const roleIds = [...roleField.matchAll(/<@&(\d+)>/g)].map((x) => x[1]).filter((r) => r !== guild.id); data.jobs.push({ id: slug(name), name, places, open: desc.includes('🟢'), roleIds, panelMessageId: (ch.id === target.id || ch.parentId === PANEL_ID) ? m.id : null, threadId: ch.parentId === PANEL_ID && ch.id !== target.id ? ch.id : null, stats: { received: 0, accepted: 0, refused: 0, closed: 0 } }); console.log(`Métier restauré depuis le panneau : ${name}`); } } save(); } catch (e) { console.error('Restauration métiers :', e.message); } } async function refreshMainPanel(guild) {
  const ch = await panelChannel(guild);
  const embed = new EmbedBuilder().setTitle('💼 Recrutement métiers — Angers RP [WL]')
    .setColor(0x3498db)
    .setDescription('Choisis un métier ci-dessous et clique sur **Postuler** quand les candidatures sont ouvertes.\n\n👑 *Gabriel : bouton ci-dessous pour ajouter un métier. Sur chaque métier : Ouvrir/Fermer, Places, Rôles (qui peut donner les réponses), Stats.*');
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('addjob').setLabel('➕ Ajouter un métier (Gabriel)').setStyle(ButtonStyle.Primary));
  if (data.mainPanelMessageId) {
    const m = await ch.messages.fetch(data.mainPanelMessageId).catch(() => null);
    if (m) { await m.edit({ embeds: [embed], components: [row] }); return ch; }
  }
  const m = await ch.send({ embeds: [embed], components: [row] });
  data.mainPanelMessageId = m.id; save();
  return ch;
}
const RESULT_ID = '1587174136365719582'; const HISTORY_ID = '1587188584870318322'; const history = async (guild, title, desc, fields = []) => { try { const e = new EmbedBuilder().setTitle('🗂️ Historique — ' + title).setColor(0x9b59b6).setDescription(String(desc).slice(0, 4000)).setTimestamp().setFooter({ text: 'Historique candidatures métiers — Angers RP' }); if (fields.length) e.addFields(fields.slice(0, 25).map((f) => ({ name: String(f.name).slice(0, 256), value: String(f.value || '—').slice(0, 1024) }))); for (const id of [HISTORY_ID, RESULT_ID]) { const ch = await guild.channels.fetch(id).catch(() => null); await ch?.send({ embeds: [e] }).catch((err) => console.error('Historique :', err.message)); } } catch (err) { console.error('Historique :', err.message); } }; const historyReply = async (i, metier, candidatId) => { const ch = await i.guild.channels.fetch(HISTORY_ID).catch(() => null); if (!ch?.messages) return i.reply({ content: 'Salon historique introuvable.', flags: MessageFlags.Ephemeral }); const msgs = await ch.messages.fetch({ limit: 100 }).catch(() => null); const items = [...(msgs?.values() || [])].filter((m) => m.author.id === client.user.id && m.embeds[0]?.title?.startsWith('🗂️ Historique')).filter((m) => !metier || (m.embeds[0].title + ' ' + (m.embeds[0].description || '')).toLowerCase().includes(metier.toLowerCase())).filter((m) => !candidatId || (m.embeds[0].description || '').includes(candidatId)).slice(0, 20); if (!items.length) return i.reply({ content: '🗂️ Aucun historique trouvé' + (metier ? ' pour ' + metier : '') + '. Historique complet dans <#' + HISTORY_ID + '>, aussi publié dans <#' + RESULT_ID + '>.', flags: MessageFlags.Ephemeral }); const lines = items.map((m) => '• ' + m.createdAt.toLocaleDateString('fr-FR') + ' — **' + m.embeds[0].title.replace('🗂️ Historique — ', '') + '** : ' + String(m.embeds[0].description || '').slice(0, 180) + ' ' + m.url); return i.reply({ content: ('🗂️ **Historique des candidats et réponses** (salon <#' + HISTORY_ID + '>) : ' + lines.join(' — ')).slice(0, 1900), flags: MessageFlags.Ephemeral }); }; async function postStats(guild, j, titre) {
  const embed = new EmbedBuilder().setTitle(`📊 ${titre} — ${j.name}`).setColor(0xf1c40f).setDescription(statsText(j));
  const ch = await panelChannel(guild);
  await ch.send({ embeds: [embed] }).catch(() => {});
  const resultat = await guild.channels.fetch('1587174136365719582').catch(() => null); const historiqueCh = await guild.channels.fetch('1587188584870318322').catch(() => null); await historiqueCh?.send({ content: '🏁 **Résultat métier — ' + j.name + '** (copie historique, gardée même si le résultat est supprimé)', embeds: [embed] }).catch(() => {}); await resultat?.send({ content: '🏁 **Résultat métier — ' + j.name + '** : candidature fermée' + (j.places <= 0 ? ' (personnes trouvées, places remplies)' : '') + '. Personnes acceptées : ' + ((j.acceptedIds && j.acceptedIds.length) ? j.acceptedIds.map((id) => '<@' + id + '>').join(', ') : 'voir statistiques ci-dessous') + '.', embeds: [embed] }).catch((e) => console.error('Résultat métier :', e.message)); if (LOG_CHANNEL_ID && LOG_CHANNEL_ID !== ch.id) {
    const log = await guild.channels.fetch(LOG_CHANNEL_ID).catch(() => null);
    await log?.send({ embeds: [embed] }).catch(() => {});
  }
}
function parseRoles(guild, text) {
  if (!text?.trim()) return [];
  const ids = [];
  for (const part of text.split(',').map((s) => s.trim()).filter(Boolean)) {
    const id = part.match(/\d{17,20}/)?.[0];
    const role = (id && guild.roles.cache.get(id))
      || guild.roles.cache.find((r) => r.name.toLowerCase() === part.replace(/^@/, '').toLowerCase());
    if (role && role.id !== guild.id) ids.push(role.id);
  }
  return [...new Set(ids)];
}
const field = (id, label, style = TextInputStyle.Short, required = true, value) => {
  const t = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(required);
  if (value) t.setValue(String(value).slice(0, 4000));
  return new ActionRowBuilder().addComponents(t);
};
function ticketRow(jobId, candidateId, decided) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`accept:${jobId}:${candidateId}`).setLabel('✅ Accepter').setStyle(ButtonStyle.Success).setDisabled(decided),
    new ButtonBuilder().setCustomId(`refuse:${jobId}:${candidateId}`).setLabel('❌ Refuser').setStyle(ButtonStyle.Danger).setDisabled(decided),
    new ButtonBuilder().setCustomId(`close:${jobId}:${candidateId}`).setLabel('🔒 Fermer le ticket').setStyle(ButtonStyle.Secondary));
}

const commands = [
  new SlashCommandBuilder().setName('panneau-metiers').setDescription('Publier/rafraîchir le panneau dans le salon recrutement métiers (Gabriel)'),
  new SlashCommandBuilder().setName('metier-ajouter').setDescription('Ajouter un métier (Gabriel)')
    .addStringOption((o) => o.setName('nom').setDescription('Nom du métier').setRequired(true))
    .addIntegerOption((o) => o.setName('places').setDescription('Nombre de places').setRequired(true).setMinValue(0).setMaxValue(999)),
  new SlashCommandBuilder().setName('metier-roles').setDescription('Choisir les rôles qui donnent les réponses pour un métier (Gabriel)')
    .addStringOption((o) => o.setName('metier').setDescription('Nom exact du métier').setRequired(true))
    .addRoleOption((o) => o.setName('role1').setDescription('Rôle autorisé 1'))
    .addRoleOption((o) => o.setName('role2').setDescription('Rôle autorisé 2'))
    .addRoleOption((o) => o.setName('role3').setDescription('Rôle autorisé 3'))
    .addRoleOption((o) => o.setName('role4').setDescription('Rôle autorisé 4'))
    .addRoleOption((o) => o.setName('role5').setDescription('Rôle autorisé 5')),
new SlashCommandBuilder().setName('historique').setDescription('Historique des candidats et réponses (Gabriel / direction)').addStringOption((o) => o.setName('metier').setDescription('Nom du métier, ex. AMBULANCIER')).addUserOption((o) => o.setName('candidat').setDescription('Candidat à retrouver')), ].map((c) => c.toJSON());

async function addJob(guild, name, places, roleIds) {
  let id = slug(name);
  if (jobById(id)) id = `${id}-${Date.now().toString(36)}`;
  const j = { id, name, places, open: true, roleIds, panelMessageId: null,
    stats: { received: 0, accepted: 0, refused: 0, closed: 0 } };
  data.jobs.push(j); save();
  await refreshMainPanel(guild);
  await refreshJobPanel(guild, j);
  return j;
}

client.once('ready', async () => {
  console.log(`Connecté en tant que ${client.user.tag}`);
  if (CLIENT_ID && DISCORD_TOKEN) {
    const rest = new REST().setToken(DISCORD_TOKEN);
    const route = GUILD_ID ? Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID) : Routes.applicationCommands(CLIENT_ID);
    await rest.put(route, { body: commands }).catch((e) => console.error('Commandes :', e.message));
  }
  const guild = GUILD_ID ? await client.guilds.fetch(GUILD_ID).catch(() => null) : client.guilds.cache.first();
  if (guild) {
    await restoreJobs(guild); await refreshMainPanel(guild).catch((e) => console.error('Panneau :', e.message));
    for (const j of data.jobs) await refreshJobPanel(guild, j).catch(() => {});
  }
});

client.on('interactionCreate', async (i) => {
  try {
    if (i.isRoleSelectMenu()) { if (!isGabriel(i)) return refuseConfig(i); const roleIds = i.values.filter((r) => r !== i.guild.id).slice(0, 5); if (i.customId === 'addjob-roles') { const p = pendingJobs.get(i.user.id); if (!p) return i.update({ content: '⏰ Formulaire expiré, recommence avec « Ajouter un métier ».', components: [] }); pendingJobs.delete(i.user.id); const j = await addJob(i.guild, p.name, p.places, roleIds); return i.update({ content: '✅ Métier **' + j.name + '** publié avec ' + j.places + ' places. Rôles autorisés : ' + rolesText(roleIds) + '.', components: [] }); } if (i.customId.startsWith('roles-select:')) { const j = jobById(i.customId.split(':')[1]); if (!j) return i.update({ content: 'Métier introuvable.', components: [] }); j.roleIds = roleIds; save(); await refreshJobPanel(i.guild, j); return i.update({ content: '✅ Rôles de **' + j.name + '** : ' + rolesText(roleIds) + '.', components: [] }); } } if (i.isStringSelectMenu() && i.customId === 'roles-page') { if (!isGabriel(i)) return refuseConfig(i); const p = pendingJobs.get(i.user.id); if (!p) return i.update({ content: '⏰ Formulaire expiré, recommence avec « Ajouter un métier ».', components: [] }); const chunk = sortedRoles(i.guild).slice(p.page * 25, p.page * 25 + 25); p.selected = [...p.selected.filter((id) => !chunk.some((r) => r.id === id)), ...i.values].slice(0, 5); return i.update({ content: rolePickerText(i.guild, p), components: rolePickerRows(i.guild, p) }); } if (i.isChatInputCommand()) {
      if (!isGabriel(i)) return refuseConfig(i);
      if (i.commandName === 'historique') return historyReply(i, i.options.getString('metier'), i.options.getUser('candidat')?.id); if (i.commandName === 'panneau-metiers') {
        const ch = await refreshMainPanel(i.guild);
        for (const j of data.jobs) await refreshJobPanel(i.guild, j);
        return i.reply({ content: `✅ Panneau publié dans <#${ch.id}>.`, flags: MessageFlags.Ephemeral });
      }
      if (i.commandName === 'metier-ajouter') {
        const j = await addJob(i.guild, i.options.getString('nom'), i.options.getInteger('places'), []);
        return i.reply({ content: `✅ Métier **${j.name}** ajouté (${j.places} places, ouvert). Règle ses rôles avec /metier-roles ou le bouton 👥 Rôles.`, flags: MessageFlags.Ephemeral });
      }
      if (i.commandName === 'metier-roles') {
        const name = i.options.getString('metier');
        const j = data.jobs.find((x) => x.name.toLowerCase() === name.toLowerCase() || x.id === slug(name));
        if (!j) return i.reply({ content: `❌ Métier introuvable : ${name}`, flags: MessageFlags.Ephemeral });
        j.roleIds = ['role1', 'role2', 'role3', 'role4', 'role5']
          .map((n) => i.options.getRole(n)?.id).filter((r) => r && r !== i.guild.id);
        save(); await refreshJobPanel(i.guild, j);
        return i.reply({ content: `✅ Rôles pour **${j.name}** : ${j.roleIds.length ? j.roleIds.map((r) => `<@&${r}>`).join(' ') : 'aucun (Gabriel uniquement)'}`, flags: MessageFlags.Ephemeral });
      }
    }
    if (i.isButton()) {
      const [action, jobId] = i.customId.split(':'); if (['roles-prev', 'roles-next', 'roles-clear', 'roles-validate'].includes(action)) { if (!isGabriel(i)) return refuseConfig(i); const p = pendingJobs.get(i.user.id); if (!p) return i.update({ content: '⏰ Formulaire expiré, recommence avec « Ajouter un métier ».', components: [] }); if (action === 'roles-prev') p.page--; if (action === 'roles-next') p.page++; if (action === 'roles-clear') p.selected = []; if (action !== 'roles-validate') return i.update({ content: rolePickerText(i.guild, p), components: rolePickerRows(i.guild, p) }); pendingJobs.delete(i.user.id); if (p.mode === 'edit') { const j = jobById(p.jobId); if (!j) return i.update({ content: 'Métier introuvable.', components: [] }); j.roleIds = p.selected.slice(0, 5); save(); await refreshJobPanel(i.guild, j); return i.update({ content: '✅ Rôles de **' + j.name + '** : ' + rolesText(j.roleIds) + '.', components: [] }); } const j = await addJob(i.guild, p.name, p.places, p.selected.slice(0, 5)); return i.update({ content: '✅ Métier **' + j.name + '** publié avec ' + j.places + ' places. Rôles autorisés : ' + rolesText(j.roleIds) + '.', components: [] }); } if (action === 'addjob-noroles') { if (!isGabriel(i)) return refuseConfig(i); const p = pendingJobs.get(i.user.id); if (!p) return i.update({ content: '⏰ Formulaire expiré, recommence avec « Ajouter un métier ».', components: [] }); pendingJobs.delete(i.user.id); const j = await addJob(i.guild, p.name, p.places, []); return i.update({ content: '✅ Métier **' + j.name + '** publié avec ' + j.places + ' places, sans rôle (Gabriel uniquement). Tu pourras cocher des rôles avec le bouton Rôles.', components: [] }); }
      if (action === 'addjob') {
        if (!isGabriel(i)) return refuseConfig(i);
        const m = new ModalBuilder().setCustomId('addjob-modal').setTitle('Ajouter un métier').addComponents(
          field('nom', 'Nom du métier'),
          field('places', 'Nombre de places'),
          );
        return i.showModal(m);
      }
      if (action === 'continue') {
        const p = pending.get(i.user.id);
        if (!p) return i.reply({ content: '⏰ Formulaire expiré, reclique sur Postuler.', flags: MessageFlags.Ephemeral });
        const m = new ModalBuilder().setCustomId('apply2').setTitle('Candidature (2/2)').addComponents(
          field('nomprenomrp', 'Nom et prénom RP'),
          field('motivations', 'Motivations', TextInputStyle.Paragraph),
          field('defauts', 'Défauts', TextInputStyle.Paragraph),
          field('qualites', 'Qualités', TextInputStyle.Paragraph));
        return i.showModal(m);
      }
      const j = jobById(jobId);
      if (['toggle', 'places', 'roles', 'stats'].includes(action)) {
        if (!isGabriel(i)) return refuseConfig(i);
        if (!j) return i.reply({ content: '❌ Métier introuvable.', flags: MessageFlags.Ephemeral });
        if (action === 'toggle') {
          j.open = !j.open; save(); await refreshJobPanel(i.guild, j);
          await i.reply({ content: j.open ? `🟢 Candidatures **${j.name}** ouvertes.` : `🔴 Candidatures **${j.name}** fermées.`, flags: MessageFlags.Ephemeral });
          if (!j.open) await postStats(i.guild, j, 'Recrutement fermé — statistiques');
          return;
        }
        if (action === 'stats') return i.reply({ content: `📊 **${j.name}**\n${statsText(j)}`, flags: MessageFlags.Ephemeral });
        if (action === 'places') {
          const m = new ModalBuilder().setCustomId(`places-modal:${j.id}`).setTitle(`Places — ${j.name}`.slice(0, 45))
            .addComponents(field('places', 'Nombre de places', TextInputStyle.Short, true, j.places));
          return i.showModal(m);
        }
        pendingJobs.set(i.user.id, { mode: 'edit', jobId: j.id, selected: [...(j.roleIds || [])], page: 0 }); return i.reply({ content: '👥 Coche les rôles autorisés pour **' + j.name + '** dans la liste ci-dessous (jusqu\u2019à 5) :', components: rolePickerRows(i.guild, pendingJobs.get(i.user.id)), flags: MessageFlags.Ephemeral }); if (false) { } const m = new ModalBuilder().setCustomId(`roles-modal:${j.id}`).setTitle(`Rôles — ${j.name}`.slice(0, 45))
          .addComponents(field('roles', 'Rôles autorisés (noms ou IDs, virgules)', TextInputStyle.Paragraph, false, j.roleIds.join(', ')));
        return i.showModal(m);
      }
      if (action === 'apply') {
        if (!j || !j.open || j.places <= 0) return i.reply({ content: '🔴 Les candidatures pour ce métier sont fermées.', flags: MessageFlags.Ephemeral });
        pending.set(i.user.id, { jobId: j.id });
        const m = new ModalBuilder().setCustomId('apply1').setTitle(`Candidature ${j.name} (1/2)`.slice(0, 45)).addComponents(
          field('nom', 'Nom'), field('prenom', 'Prénom'), field('agerp', 'Âge RP'),
          field('roblox', 'Pseudo Roblox'), field('discord', 'Pseudo Discord'));
        return i.showModal(m);
      }
      if (['accept', 'refuse', 'close'].includes(action)) {
        const [, jid, candidateId] = i.customId.split(':');
        const job = jobById(jid);
        if (!job) return i.reply({ content: '❌ Métier introuvable.', flags: MessageFlags.Ephemeral });
        if (action !== 'close' && !canRespond(i, job))
          return i.reply({ content: '⛔ Seuls les rôles autorisés de ce métier (et Gabriel) peuvent donner la réponse.', flags: MessageFlags.Ephemeral });
        if (action === 'close' && !canRespond(i, job) && i.user.id !== candidateId)
          return i.reply({ content: '⛔ Tu ne peux pas fermer ce ticket.', flags: MessageFlags.Ephemeral });
        if (action === 'refuse') {
          const m = new ModalBuilder().setCustomId(`refuse-modal:${job.id}:${candidateId}`).setTitle('Refuser la candidature')
            .addComponents(field('motif', 'Motif du refus', TextInputStyle.Paragraph));
          return i.showModal(m);
        }
        if (action === 'accept') {
          if (job.places <= 0) return i.reply({ content: '🎟️ Plus de places pour ce métier !', flags: MessageFlags.Ephemeral });
          job.places -= 1; job.stats.accepted += 1; job.acceptedIds = [...new Set([...(job.acceptedIds || []), candidateId])]; await history(i.guild, 'Accepté — ' + job.name, 'Candidat : <@' + candidateId + '> — accepté par <@' + i.user.id + '> — métier : **' + job.name + '** — places restantes : ' + job.places + (job.places <= 0 ? ' — candidature fermée automatiquement (personnes trouvées)' : ''));
          const full = job.places <= 0;
          if (full) job.open = false;
          save(); await refreshJobPanel(i.guild, job);
          await i.update({ components: [ticketRow(job.id, candidateId, true)] });
          await i.channel.send(`✅ <@${candidateId}> **Candidature acceptée** pour **${job.name}** par <@${i.user.id}> ! Places restantes : **${job.places}**.`);
          await client.users.fetch(candidateId).then((u) => u.send(`✅ Ta candidature **${job.name}** sur Angers RP [WL] est **acceptée** !`)).catch(() => {});
          if (full) await postStats(i.guild, job, 'Recrutement fermé (plus de places) — statistiques');
          return;
        }
        job.stats.closed += 1; save(); await history(i.guild, 'Ticket fermé — ' + job.name, 'Candidat : <@' + candidateId + '> — ticket fermé par <@' + i.user.id + '> — métier : **' + job.name + '**');
        await i.reply(`🔒 Ticket fermé par <@${i.user.id}>. Suppression dans 5 secondes…\n${statsText(job)}`);
        setTimeout(() => i.channel.delete().catch(() => {}), 5000);
        return;
      }
    }
    if (i.isModalSubmit()) {
      const [action, jobId, candidateId] = i.customId.split(':');
      if (action === 'addjob-modal') {
        if (!isGabriel(i)) return refuseConfig(i);
        const places = Math.max(0, parseInt(i.fields.getTextInputValue('places'), 10) || 0);
        const name = i.fields.getTextInputValue('nom').trim(); pendingJobs.set(i.user.id, { name, places, selected: [], page: 0, mode: 'add' }); return i.reply({ content: '👥 **' + name + '** (' + places + ' places) — coche les rôles autorisés dans la liste ci-dessous (jusqu\u2019à 5), puis le métier sera publié :', components: rolePickerRows(i.guild, pendingJobs.get(i.user.id)), flags: MessageFlags.Ephemeral }); if (false) { const j = await addJob(i.guild, name, places,
          parseRoles(i.guild, i.fields.getTextInputValue('roles'))); }
        if (false) return i.reply({ content: `✅ Métier **${j.name}** ajouté : ${j.places} places, candidatures ouvertes, rôles : ${j.roleIds.length ? j.roleIds.map((r) => `<@&${r}>`).join(' ') : 'Gabriel uniquement'}.`, flags: MessageFlags.Ephemeral });
      }
      if (action === 'places-modal' || action === 'roles-modal') {
        if (!isGabriel(i)) return refuseConfig(i);
        const j = jobById(jobId);
        if (!j) return i.reply({ content: '❌ Métier introuvable.', flags: MessageFlags.Ephemeral });
        if (action === 'places-modal') j.places = Math.max(0, parseInt(i.fields.getTextInputValue('places'), 10) || 0);
        else j.roleIds = parseRoles(i.guild, i.fields.getTextInputValue('roles'));
        save(); await refreshJobPanel(i.guild, j);
        return i.reply({ content: `✅ **${j.name}** mis à jour. Places : **${j.places}** · Rôles : ${j.roleIds.length ? j.roleIds.map((r) => `<@&${r}>`).join(' ') : 'Gabriel uniquement'}`, flags: MessageFlags.Ephemeral });
      }
      if (action === 'apply1') {
        const p = pending.get(i.user.id);
        if (!p) return i.reply({ content: '⏰ Formulaire expiré, reclique sur Postuler.', flags: MessageFlags.Ephemeral });
        Object.assign(p, {
          nom: i.fields.getTextInputValue('nom'), prenom: i.fields.getTextInputValue('prenom'),
          agerp: i.fields.getTextInputValue('agerp'), roblox: i.fields.getTextInputValue('roblox'),
          discord: i.fields.getTextInputValue('discord'),
        });
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('continue').setLabel('➡️ Continuer (2/2)').setStyle(ButtonStyle.Primary));
        return i.reply({ content: '✅ Première partie reçue ! Clique pour la suite : nom et prénom RP, motivations, défauts, qualités.', components: [row], flags: MessageFlags.Ephemeral });
      }
      if (action === 'apply2') {
        const p = pending.get(i.user.id);
        const j = p && jobById(p.jobId);
        if (!j) return i.reply({ content: '⏰ Formulaire expiré, reclique sur Postuler.', flags: MessageFlags.Ephemeral });
        if (!j.open || j.places <= 0) return i.reply({ content: '🔴 Les candidatures viennent de fermer pour ce métier.', flags: MessageFlags.Ephemeral });
        pending.delete(i.user.id);
        Object.assign(p, {
          nomprenomrp: i.fields.getTextInputValue('nomprenomrp'),
          motivations: i.fields.getTextInputValue('motivations'),
          defauts: i.fields.getTextInputValue('defauts'),
          qualites: i.fields.getTextInputValue('qualites'),
        });
        const allow = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory];
        const overwrites = [
          { id: i.guild.id, deny: [PermissionFlagsBits.ViewChannel] },
          { id: i.user.id, allow },
          { id: client.user.id, allow: [...allow, PermissionFlagsBits.ManageChannels] },
          ...j.roleIds.map((r) => ({ id: r, allow })),
        ];
        if (OWNER_ID) overwrites.push({ id: OWNER_ID, allow });
        const ticket = await i.guild.channels.create({
          name: `candidature-${slug(j.name)}-${slug(i.user.username)}`.slice(0, 90),
          type: ChannelType.GuildText,
          parent: TICKET_CATEGORY_ID || undefined,
          permissionOverwrites: overwrites,
          topic: `Candidature ${j.name} de ${i.user.tag}`,
        });
        j.stats.received += 1; save();
        const embed = new EmbedBuilder().setTitle(`📝 Candidature — ${j.name}`).setColor(0x3498db)
          .setDescription(`Candidat : <@${i.user.id}> · Places restantes : **${j.places}**`)
          .addFields(
            { name: 'Nom', value: p.nom, inline: true }, { name: 'Prénom', value: p.prenom, inline: true },
            { name: 'Âge RP', value: p.agerp, inline: true }, { name: 'Pseudo Roblox', value: p.roblox, inline: true },
            { name: 'Pseudo Discord', value: p.discord, inline: true }, { name: 'Nom et prénom RP', value: p.nomprenomrp, inline: true },
            { name: 'Motivations', value: p.motivations.slice(0, 1024) },
            { name: 'Défauts', value: p.defauts.slice(0, 1024) },
            { name: 'Qualités', value: p.qualites.slice(0, 1024) });
        const mentions = [OWNER_ID && `<@${OWNER_ID}>`, ...j.roleIds.map((r) => `<@&${r}>`)].filter(Boolean).join(' ');
        await ticket.send({ content: `${mentions} Nouvelle candidature **${j.name}** de <@${i.user.id}> !`, embeds: [embed], components: [ticketRow(j.id, i.user.id, false)] });
        await history(i.guild, 'Candidature reçue — ' + j.name, 'Candidat : <@' + i.user.id + '> (' + i.user.username + ') — métier : **' + j.name + '** — ticket : <#' + ticket.id + '>', Object.entries(p).map(([k, v]) => ({ name: k, value: String(v) }))); return i.reply({ content: `✅ Candidature envoyée ! Ton ticket privé : <#${ticket.id}>`, flags: MessageFlags.Ephemeral });
      }
      if (action === 'refuse-modal') {
        const j = jobById(jobId);
        if (!j || !canRespond(i, j)) return i.reply({ content: '⛔ Seuls les rôles autorisés de ce métier (et Gabriel) peuvent donner la réponse.', flags: MessageFlags.Ephemeral });
        const motif = i.fields.getTextInputValue('motif');
        j.stats.refused += 1; save(); await history(i.guild, 'Refusé — ' + j.name, 'Candidat : <@' + candidateId + '> — refusé par <@' + i.user.id + '> — métier : **' + j.name + '** — motif : ' + motif);
        await i.reply({ content: `❌ <@${candidateId}> **Candidature refusée** pour **${j.name}** par <@${i.user.id}>.\n**Motif :** ${motif}` });
        await i.message?.edit({ components: [ticketRow(j.id, candidateId, true)] }).catch(() => {});
        await client.users.fetch(candidateId).then((u) => u.send(`❌ Ta candidature **${j.name}** sur Angers RP [WL] est **refusée**. Motif : ${motif}`)).catch(() => {});
        return;
      }
    }
  } catch (e) {
    console.error(e);
    const msg = { content: `⚠️ Erreur : ${e.message}`, flags: MessageFlags.Ephemeral };
    if (i.replied || i.deferred) await i.followUp(msg).catch(() => {});
    else await i.reply(msg).catch(() => {});
  }
});

if (!DISCORD_TOKEN) console.error('DISCORD_TOKEN manquant : ajoute-le dans les variables Render.');
else client.login(DISCORD_TOKEN);
