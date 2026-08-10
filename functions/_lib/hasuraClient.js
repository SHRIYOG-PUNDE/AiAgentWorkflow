// Thin admin-secret GraphQL client. Every write in this project that isn't
// covered by a plain Hasura row permission goes through here, using
// HASURA_GRAPHQL_ADMIN_SECRET so the function is a trusted, auditable
// caller — never something a browser client can reach directly.

const HASURA_URL = process.env.HASURA_GRAPHQL_GRAPHQL_URL || process.env.NHOST_GRAPHQL_URL;
const ADMIN_SECRET = process.env.HASURA_GRAPHQL_ADMIN_SECRET;

async function gqlAdmin(query, variables = {}) {
  if (!HASURA_URL) {
    throw new Error('HASURA_GRAPHQL_GRAPHQL_URL / NHOST_GRAPHQL_URL is not set');
  }
  const res = await fetch(HASURA_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-hasura-admin-secret': ADMIN_SECRET,
    },
    body: JSON.stringify({ query, variables }),
  });

  const json = await res.json();
  if (json.errors) {
    const message = json.errors.map((e) => e.message).join('; ');
    const err = new Error(`GraphQL error: ${message}`);
    err.graphqlErrors = json.errors;
    throw err;
  }
  return json.data;
}

module.exports = { gqlAdmin };
