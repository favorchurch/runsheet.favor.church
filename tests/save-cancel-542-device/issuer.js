/**
 * A stand-in identity provider for the device checks: it answers only the discovery document the app's sign-out
 * route reads before it signs out. Nothing here signs anyone in.
 */
const http = require('http');

const port = Number(process.argv[2]);
const issuer = `http://127.0.0.1:${port}/`;

http
  .createServer((request, response) => {
    response.setHeader('content-type', 'application/json');
    if (request.url !== '/.well-known/openid-configuration') return response.end('{}');
    return response.end(
      JSON.stringify({
        issuer,
        authorization_endpoint: `${issuer}authorize`,
        token_endpoint: `${issuer}oauth/token`,
        jwks_uri: `${issuer}.well-known/jwks.json`,
        end_session_endpoint: `${issuer}oidc/logout`,
        response_types_supported: ['code'],
        id_token_signing_alg_values_supported: ['RS256'],
      }),
    );
  })
  .listen(port, '127.0.0.1');
