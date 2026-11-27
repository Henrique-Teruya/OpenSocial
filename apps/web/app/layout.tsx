import type { Metadata } from 'next'
import logo from '../public/opensocial-ai-dois-picos-barras-120.png'
import './style.css'
export const metadata: Metadata = {
  title: 'OpenSocial · Publicações',
  description: 'Agende vídeos e acompanhe os resultados das suas contas.',
  icons: { icon: { url: logo.src, type: 'image/png', sizes: `${logo.width}x${logo.height}` } },
}
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  )
}
