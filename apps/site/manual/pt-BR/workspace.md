# Gerenciar workspace e projetos

Separe campanhas por projeto e mantenha um fuso comum para a equipe.

![Seletor de workspace na barra lateral](../media/overview.webp)

## No estúdio

1. Use o seletor da barra lateral para mudar o workspace ativo.
2. Escolha o projeto ao enviar mídias e ao montar a campanha.

Pela API, use `workspace_create` para criar um workspace e `workspace_update` para alterar o nome e o fuso. Use `projects_create` para criar um projeto e `projects_update` para renomeá-lo.

## Conferir o resultado

Se o projeto ou a mídia desaparecer dos filtros, confira o workspace ativo e o projeto do arquivo. O agente deve obter os IDs em `workspace_get` e `projects_list`.
