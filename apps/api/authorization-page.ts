import type { FastifyReply } from 'fastify'
import type { BrokerPlatform } from '../../packages/integrations/broker-client.ts'
export function authorizationPage(reply: FastifyReply, platform: BrokerPlatform) {
  // Chrome needs a same-origin referrer policy to send Origin with the local form.
  return reply
    .header('Cache-Control', 'no-store')
    .header('Referrer-Policy', 'same-origin')
    .header(
      'Content-Security-Policy',
      "default-src 'none'; form-action 'self' https://accounts.google.com https://www.instagram.com https://www.facebook.com https://www.tiktok.com; frame-ancestors 'none'",
    )
    .type('text/html')
    .send(
      '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Conectar ao OpenSocial</title><main><h1>Conectar ' +
        platform +
        ' ao OpenSocial</h1><p>Use o código exibido na instalação que você está autorizando a acessar sua conta.</p><form method="post"><label>Código do OpenSocial <input required name="userCode" maxlength="8" autocomplete="off"></label> <button>Continuar na rede</button></form></main></html>',
    )
}
