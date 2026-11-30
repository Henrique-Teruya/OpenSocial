export const release =
  'https://github.com/Henrique-Teruya/OpenSocial-Downloads/releases/download/v0.1.1-test.1'
export const installers = [
  {
    platform: 'macOS',
    chip: 'Apple Silicon',
    file: 'OpenSocial-0.1.1-macOS-arm64-unsigned.pkg',
    support: 'Mac com chip da série M e macOS 13.5 ou posterior.',
  },
  {
    platform: 'macOS',
    chip: 'Intel',
    file: 'OpenSocial-0.1.1-macOS-x86_64-unsigned.pkg',
    support: 'Mac com processador Intel e macOS 13.5 ou posterior.',
  },
  {
    platform: 'Windows',
    chip: 'Intel ou AMD x64',
    file: 'OpenSocial-0.1.1-windows-x64-unsigned.exe',
    support: 'Instalador de teste por usuário, sem assinatura Authenticode.',
  },
  {
    platform: 'Linux',
    chip: 'Debian e Ubuntu',
    file: 'OpenSocial-0.1.1-linux-amd64.deb',
    support: 'Pacote para Debian 12 e Ubuntu 24.04 em computadores x86-64.',
  },
]
