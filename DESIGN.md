# OpenSocial

## Referência

O Firecrawl capturou a página inicial do 21st.dev em desktop com viewport de 1440 × 1000. A captura mostra fundo claro, títulos densos, uma grande prévia do produto, navegação lateral dentro da prévia e grupos de cartões com exemplos visuais. O Firecrawl identificou General Sans e Inter, azul `#0033FF` para a ação principal e raios de 8 a 10 px nos controles. A captura documenta o estado inicial em desktop. [Página analisada](https://21st.dev/)

## Sistema visual do OpenSocial

| Papel                    | Valor                 | Uso                                          |
| ------------------------ | --------------------- | -------------------------------------------- |
| Fundo                    | `#f4f5f7`             | Página pública e navegação do estúdio        |
| Superfície               | `#ffffff`             | Formulários, painéis e cartões               |
| Texto e texto secundário | `#172034` e `#526074` | Títulos, rótulos e descrições                |
| Divisórias               | `#d8dde5`             | Bordas de cartões, navegação e grupos        |
| Ação e seleção           | `#b73346` e `#f8e8ea` | Botões primários, links, foco e seleção      |
| Superfície escura        | `#17243a`             | Filme, assinatura e ilustração de acesso     |
| Raios                    | 8, 12 e 20 px         | Controles, painéis e contêineres em destaque |

DM Sans é a família de interface e dos títulos. Títulos têm peso 700, entrelinha próxima de 1 e espaçamento compacto. Números de calendário e métricas usam algarismos tabulares onde o alinhamento facilita a leitura. Escolhas de cor, tipografia e escala pertencem à implementação do OpenSocial.

## Layout e componentes

- **Página pública.** A apresentação é assimétrica, com a proposta à esquerda e o filme reproduzível à direita. A linha do tempo usa fotogramas de _Entre Picos_, junto ao nome e à duração do arquivo. A seção de recursos reúne edição, modelos, calendário e insights em uma grade de duas colunas. As demonstrações usam os controles, dados ilustrativos e mídias do próprio projeto.
- **Estúdio.** A navegação lateral usa uma superfície neutra, com destaque vermelho para a seção ativa e para a ação de criar conversa. Conteúdo e formulários usam painéis de superfície sólida. O tema escuro redefine fundo, bordas, texto, seleção e foco por meio das variáveis do estúdio.
- **Telas estreitas.** A página pública passa para uma coluna a partir de 780 px. Os links de recursos podem ocupar mais de uma linha. O estúdio usa menu lateral recolhível a partir de 700 px. Controles interativos exibem contorno ao receber foco pelo teclado.

Os valores compartilhados ficam em `apps/site/design-tokens.css`. A página pública os carrega em `apps/site/site.css`, e o estúdio em `apps/web/app/style.css`.
