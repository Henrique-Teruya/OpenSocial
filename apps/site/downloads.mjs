export const release =
  'https://github.com/Henrique-Teruya/OpenSocial-Downloads/releases/download/v0.1.0-test.1'
export const installers = [
  {
    platform: 'macOS',
    chip: 'Apple Silicon',
    file: 'OpenSocial-0.1.0-macOS-arm64-unsigned.pkg',
    size: '81,0 MB',
    support:
      'macOS 13.5 ou posterior, chip da série M. Pacote verificado. O teste em um Mac com este chip está pendente.',
    hash: '886d997849ca00e6d21c5441ca05f08cbc5dea95731ff1212ec47defce0714bd',
  },
  {
    platform: 'macOS',
    chip: 'Intel',
    file: 'OpenSocial-0.1.0-macOS-x86_64-unsigned.pkg',
    size: '84,1 MB',
    support:
      'macOS 13.5 ou posterior, processador Intel. Janela do aplicativo e comando opensocial testados em um Mac Intel.',
    hash: 'e32fba17e0e5a7b9aaa135fd7cc7a328cd75082ca34c55402dc53ab429f513cb',
  },
  {
    platform: 'Linux',
    chip: 'Debian e Ubuntu',
    file: 'OpenSocial-0.1.0-linux-amd64.deb',
    size: '57,4 MB',
    support:
      'Computadores x86-64. Instalação, serviço local e fila testados no Debian 12 e no Ubuntu 24.04.',
    hash: '240603d61969ff1374c44de70ea005db71b163e2291f6bf98e03a147d96aff30',
  },
]
