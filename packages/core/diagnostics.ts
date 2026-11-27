import packageInfo from '../../package.json' with { type: 'json' }
import {
  accountAccessToken,
  capabilities,
  ProviderError,
  tiktokCreatorInfo,
  tiktokPosting,
  verifyPublisherProfile,
} from '../integrations/index.ts'
import type { Row } from '../database/index.ts'
import { maxBytes } from '../storage/index.ts'
import type { Context } from './catalog.ts'
import { Fault } from './config.ts'

export function installationInfo() {
  return {
    version: packageInfo.version,
    apiVersion: '1.1',
    features: {
      deliveryHistory: 1,
      remotePostListing: 1,
      batches: 1,
      agentOAuth: true,
      tiktokPosting: tiktokPosting() ?? 'disabled',
    },
    maxUploadBytes: maxBytes(),
  }
}

export function problem(code: string, message: string, action: string, operation: string) {
  return { code, message, action, operation }
}

export async function accountDiagnostic(c: Context, account: Row, verify = false) {
  const base = capabilities(account)
  let handle = (account.handle ?? null) as string | null
  const operation = 'accounts_list'
  const mode = account.platform === 'tiktok' ? (tiktokPosting() ?? 'disabled') : null
  const profileCheck = account.platform === 'youtube' || account.platform === 'instagram'
  let publisher: Awaited<ReturnType<typeof tiktokCreatorInfo>> | undefined
  let blocked = !base.connected
    ? problem('account_not_connected', 'Reconecte a conta para publicar.', 'reconnect', operation)
    : !c.a.scopes.includes('publish') || c.a.role === 'viewer'
      ? problem(
          'publish_scope_required',
          'A conexão do agente precisa da permissão de publicação.',
          'authorize_agent',
          operation,
        )
      : mode === 'disabled'
        ? problem(
            'tiktok_posting_disabled',
            'Esta instalação ainda aguarda a ativação do Direct Post.',
            'configure_tiktok',
            operation,
          )
        : !base.publish
          ? problem(
              'provider_scope_required',
              'A rede ainda não autorizou a publicação nesta conta.',
              'reconnect',
              operation,
            )
          : null
  if (!handle && account.platform === 'instagram' && /^[\w.]+$/.test(account.name))
    handle = '@' + account.name
  if (verify && base.connected && ((profileCheck && (!blocked || !handle)) || (mode && !blocked))) {
    try {
      const deadline = AbortSignal.timeout(5000)
      if (profileCheck) {
        handle = (await verifyPublisherProfile(c.q, account, deadline)) ?? handle
      } else {
        publisher = await tiktokCreatorInfo(
          await accountAccessToken(c.q, account, deadline),
          deadline,
        )
        if (publisher.username) handle = '@' + publisher.username
      }
    } catch (e) {
      blocked ??= providerProblem(e, operation)
    }
  }
  return {
    handle,
    publisher,
    diagnosis: {
      publish: !blocked,
      schedule: !blocked,
      verification:
        (mode || profileCheck) && !verify && !blocked
          ? ('required' as const)
          : ('checked' as const),
      mode,
      publicPosting:
        account.platform === 'tiktok'
          ? mode === 'production' &&
            !blocked &&
            (publisher ? publisher.privacy.includes('PUBLIC_TO_EVERYONE') : null)
          : null,
      ownerConsentRequired: account.platform === 'tiktok',
      remoteListing:
        account.platform === 'tiktok'
          ? account.scopes?.includes('video.list')
            ? 'public_only'
            : 'authorization_required'
          : null,
      blocked,
      confirmation: mode && !blocked ? ('owner_per_video' as const) : null,
    },
  }
}

function providerProblem(error: unknown, operation: string) {
  if (error instanceof Fault && error.code === 'tiktok_private_account_required')
    return problem(error.code, error.message, 'choose_private_test_account', operation)
  if (error instanceof Fault && error.code === 'provider_account_mismatch')
    return problem(error.code, error.message, 'reconnect', operation)
  if (error instanceof ProviderError && [401, 403].includes(error.status))
    return problem(
      'provider_authorization_required',
      'Revise a autorização de publicação nesta rede.',
      'reconnect',
      operation,
    )
  if (error instanceof Fault && error.code === 'tiktok_unavailable')
    return problem(error.code, error.message, 'retry', operation)
  return problem(
    'provider_check_unavailable',
    'A rede não confirmou a disponibilidade da conta. Tente novamente.',
    'retry',
    operation,
  )
}
