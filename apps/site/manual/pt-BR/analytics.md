# Comparar o desempenho dos vídeos

Compare visualizações, curtidas e comentários de todos os vídeos. O período inicial inclui hoje e os 29 dias anteriores no fuso do estúdio.

![Painel com evolução dos vídeos, inscritos e visualizações por rede](../media/analytics.webp)

## No estúdio

1. Abra **Analytics**. Use **Rede**, **Conta**, **Data inicial** e **Data final** para definir o que entra nos gráficos.
2. Use o controle abaixo do gráfico de linhas para consultar os valores de uma data. Cada ponto soma a última contagem medida de cada vídeo até aquela data no período. O gráfico de cada rede mostra também seguidores ou inscritos no eixo da direita. Se houver várias contas na mesma rede, use o seletor no topo do gráfico para alternar entre elas.
3. O gráfico de barras ordena as redes pela soma das últimas visualizações medidas de cada vídeo no período. Para consultar um vídeo específico, abra seus detalhes em **Publicações** ou no **Calendário**.

## Pela API ou MCP

`analytics_overview` retorna as séries diárias e o ranking. `analytics_list` consulta medições por publicação, e `analytics_csv` exporta as medições com os filtros informados.

## Conferir o resultado

O histórico de seguidores começa na primeira coleta autorizada. O traço indica um valor indisponível. O zero indica uma contagem informada pela rede.
