-- A conta "Pagali": onde cai o Pix da Loja Integrada (Contas a receber, 25/12/2026). Id fixo, como o do Mercado Pago: a baixa
-- automatica a acha por ele. Se ja houver uma com este nome, criada na tela, ela passa a ser esta (as baixas dela acompanham
-- pelo ON UPDATE CASCADE); o nome e unico.
UPDATE "ContaBancaria" SET "id" = 'pagali', "ativa" = true
WHERE "id" = (SELECT "id" FROM "ContaBancaria" WHERE lower(trim("nome")) = 'pagali' ORDER BY "ordem" LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "ContaBancaria" WHERE "id" = 'pagali');

INSERT INTO "ContaBancaria" ("id", "nome", "ordem")
SELECT 'pagali', 'Pagali', COALESCE(MAX("ordem"), 0) + 1 FROM "ContaBancaria"
HAVING NOT EXISTS (SELECT 1 FROM "ContaBancaria" WHERE "id" = 'pagali');
