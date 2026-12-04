# Fotos de equipamentos (opcional)

O jogo desenha ilustrações próprias (SVG) de cada equipamento. Se você quiser usar fotos:

1. Coloque o arquivo de imagem nesta pasta (PNG, JPG ou WebP; fundo transparente fica melhor).
2. Registre o arquivo em `manifest.json`, usando o id do modelo como chave:

```json
{
  "dell_r660": "dell_r660.png",
  "hpe_dl360": "dl360.webp"
}
```

Os ids dos modelos ficam em `src/game/data/equipment.js`. A foto aparece na loja, no configurador e
no painel de detalhes. A elevação do rack continua usando as ilustrações, porque elas mostram o estado
de cada disco e fonte.

Use apenas imagens que você tenha direito de usar. Fotos de produto dos fabricantes costumam ser
protegidas por direitos autorais.
