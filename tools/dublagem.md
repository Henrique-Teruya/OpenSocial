# Dublagem

Use OpenVoice V2 para dublar entre português brasileiro e inglês e preservar o timbre da referência. Pergunte qual o idioma de destino se o pedido e a fala não deixarem a direção clara.

Primeiro, transcreva a fala com tempos por segmento. Use o modo de análise do estúdio e o comando studio-voice transcribe. Traduza cada segmento para fala natural no idioma de destino, mantendo a intenção, as pausas e a duração aproximada. Não invente fala para um trecho silencioso.

No renderizador de voz, studio-voice dub usa Kokoro para a voz-base no idioma de destino e OpenVoice para conversão de timbre. Para pt-BR use uma voz brasileira. Forneça os segmentos traduzidos com início e fim. Use áudio limpo do falante como referência. Para várias vozes, separe as referências por falante ou peça esclarecimento. Preserve trilhas de fundo separadas quando fornecidas. Ao substituir a voz de um vídeo, use FFmpeg para manter a imagem e trocar a faixa de áudio. Entregue o áudio ou vídeo reproduzível no formato solicitado.

Valide a duração e a inteligibilidade. Se os modelos estiverem indisponíveis, informe qual preparação é necessária e permita retomar a edição.
