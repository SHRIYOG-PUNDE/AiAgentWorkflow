import Head from 'next/head';
import { NhostProvider } from '@nhost/react';
import { ApolloProvider } from '@apollo/client';
import { nhost } from '../lib/nhost';
import { apolloClient } from '../lib/apollo';
import { OrgProvider } from '../context/OrgContext';
import '../styles/globals.css';

export default function App({ Component, pageProps }) {
  return (
    <NhostProvider nhost={nhost}>
      <ApolloProvider client={apolloClient}>
        <OrgProvider>
          <Head>
            <title>AI Agent Workflow Builder</title>
            <link rel="preconnect" href="https://fonts.googleapis.com" />
            <link
              href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap"
              rel="stylesheet"
            />
          </Head>
          <Component {...pageProps} />
        </OrgProvider>
      </ApolloProvider>
    </NhostProvider>
  );
}
