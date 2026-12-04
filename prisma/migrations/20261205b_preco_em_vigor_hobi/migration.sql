-- Chat da loja (o Hobi): o preco da visao publica e o EM VIGOR, o da promocao da Loja e balcao quando ha uma ativa
-- (Central de promocoes, Tarefa 9). GERADO por src/lib/riseAi/cliente/sqlDoPapel.js (`sqlDaMigracaoDoPrecoEmVigor`); o
-- teste:ia-isolamento confere que este arquivo e igual a saida do gerador. O papel rise_ia nao ganha concessao em "Promocao".
CREATE OR REPLACE VIEW ia_produto_publico AS
SELECT
    p."sku" AS "sku",
    p."tituloBase" AS "nome",
    p."marca" AS "marca",
    p."modelo" AS "modelo",
    COALESCE((SELECT pr."precoPromocional" FROM "Promocao" pr WHERE pr."produtoId" = p."id" AND pr."grupo" = 'LOJA_BALCAO' AND pr."situacao" = 'ATIVA' ORDER BY pr."criadoEm" DESC LIMIT 1), p."precoVenda") AS "preco",
    CASE WHEN p."estoque" IS NULL OR p."estoque" <= 0 THEN 'em falta' WHEN p."estoque" <= 3 THEN 'poucas unidades' ELSE 'disponível' END AS "faixa",
    p."urlLojaIntegrada" AS "link",
    (SELECT a."idExterno" FROM "Anuncio" a WHERE a."produtoId" = p."id" AND a."canal" = 'LOJA_INTEGRADA' AND a."idExterno" IS NOT NULL ORDER BY a."criadoEm" LIMIT 1) AS "liId",
    (SELECT f."arquivo" FROM "ProdutoArquivo" f WHERE f."produtoId" = p."id" AND f."tipo" = 'IMAGEM' AND f."papel" = 'FOTO' ORDER BY f."principal" DESC, f."ordem", f."criadoEm" LIMIT 1) AS "foto",
    p."descricaoBase" AS "descricao",
    p."tipo"::text AS "tipo",
    translate(lower(coalesce("tituloBase", '') || ' ' || coalesce("sku", '') || ' ' || coalesce("marca", '') || ' ' || coalesce("modelo", '') || ' ' || coalesce("ean", '')), 'áàâãäåéèêëíìîïóòôõöúùûüçñýÿ', 'aaaaaaeeeeiiiiooooouuuucnyy') AS "busca",
    translate(lower(coalesce("tituloBase", '') || ' ' || coalesce("sku", '') || ' ' || coalesce("marca", '') || ' ' || coalesce("modelo", '') || ' ' || coalesce("ean", '') || ' ' || coalesce("descricaoBase", '')), 'áàâãäåéèêëíìîïóòôõöúùûüçñýÿ', 'aaaaaaeeeeiiiiooooouuuucnyy') AS "buscaAmpla"
FROM "Produto" p
WHERE p."ativo" AND p."urlLojaIntegrada" IS NOT NULL AND p."urlLojaIntegrada" <> '';
