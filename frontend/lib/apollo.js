import { ApolloClient, InMemoryCache, HttpLink, split } from '@apollo/client';
import { GraphQLWsLink } from '@apollo/client/link/subscriptions';
import { setContext } from '@apollo/client/link/context';
import { getMainDefinition } from '@apollo/client/utilities';
import { createClient as createWsClient } from 'graphql-ws';
import { nhost } from './nhost';

const httpUrl = process.env.NEXT_PUBLIC_GRAPHQL_URL || 'http://localhost:1337/v1/graphql';
const wsUrl = httpUrl.replace(/^http/, 'ws');

const httpLink = new HttpLink({ uri: httpUrl });

const authLink = setContext(async (_, { headers }) => {
  const token = nhost.auth.getAccessToken();
  return {
    headers: {
      ...headers,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
  };
});

// Subscriptions (step_runs live progress) need the same bearer token, but
// refreshed on each connection since websocket connections are long-lived.
const wsLink =
  typeof window !== 'undefined'
    ? new GraphQLWsLink(
        createWsClient({
          url: wsUrl,
          connectionParams: () => {
            const token = nhost.auth.getAccessToken();
            return { headers: token ? { authorization: `Bearer ${token}` } : {} };
          },
        })
      )
    : null;

const splitLink =
  typeof window !== 'undefined'
    ? split(
        ({ query }) => {
          const def = getMainDefinition(query);
          return def.kind === 'OperationDefinition' && def.operation === 'subscription';
        },
        wsLink,
        authLink.concat(httpLink)
      )
    : authLink.concat(httpLink);

export const apolloClient = new ApolloClient({
  link: splitLink,
  cache: new InMemoryCache(),
});
