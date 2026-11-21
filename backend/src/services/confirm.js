// Destructive workspace actions require the admin to type the organisation
// name. Checked on the server so a stray request cannot wipe data.
async function confirmsOrgName(client, orgId, typed) {
  if (typeof typed !== 'string') return false;
  const { rows: [o] } = await client.query('SELECT name FROM organisations WHERE id = $1', [orgId]);
  return !!o && typed.trim() === o.name.trim();
}

module.exports = { confirmsOrgName };
