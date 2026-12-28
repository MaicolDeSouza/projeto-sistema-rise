#!/usr/bin/env bash
# Grava no .env da VPS a senha de aplicativo do Google da conta que manda os e-mails da loja. Quem digita e o dono, no
# terminal dele: a senha nao aparece na tela, nao vai para o chat, para o git nem para a lista de processos.
#
#   ssh -t -i ~/.ssh/rise_vps rise@<vps> "bash /srv/rise/app/deploy/senha-do-email.sh"
#
# NAO libera envio nenhum a cliente: as travas EMAIL_DA_NOTA e EMAIL_ENVIO ficam como estao.
set -euo pipefail
cd "$(dirname "$0")/.."

CONTA="contato@4hobby.com.br"
[ -f .env ] || { echo "Sem .env em $(pwd): nada foi feito."; exit 1; }

echo "Senha de aplicativo do Google de ${CONTA} (16 letras; ela nao aparece enquanto voce cola)."
read -rsp "Cole a senha e aperte Enter: " SENHA
echo
# O Google mostra a senha em quatro grupos com espaco.
SENHA="$(printf '%s' "${SENHA}" | tr -d '[:space:]')"
if ! printf '%s' "${SENHA}" | grep -qE '^[a-z]{16}$'; then
  echo "Nao parece uma senha de aplicativo (sao 16 letras minusculas). Nada foi feito."
  exit 1
fi

umask 077
COPIA=".env.bak-$(date +%Y%m%d-%H%M%S)"
cp -p .env "${COPIA}"
NOVO="$(mktemp .env.novo.XXXXXX)"
trap 'rm -f "${NOVO}"' EXIT
grep -vE '^[[:space:]]*EMAIL_SMTP_(USUARIO|SENHA)=' .env > "${NOVO}"
# O .env pode terminar sem quebra de linha: sem isto a linha nova colaria na ultima.
[ -z "$(tail -c1 "${NOVO}")" ] || echo >> "${NOVO}"
printf 'EMAIL_SMTP_USUARIO=%s\nEMAIL_SMTP_SENHA=%s\n' "${CONTA}" "${SENHA}" >> "${NOVO}"
unset SENHA
# `cat`, e nao `mv`: mantem o dono e a permissao do .env.
cat "${NOVO}" > .env

echo "Senha gravada (copia do .env de antes em ${COPIA}). Reiniciando o Rise, uns 20 segundos..."
docker compose up -d --no-build app worker
echo "Pronto. Nenhum e-mail foi enviado e o envio a clientes continua desligado."
