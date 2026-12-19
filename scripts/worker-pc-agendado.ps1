# Varredura semanal das lojas "Varrer pelo PC" (pedido do dono em 19/12/2026, Opcao 1): chamado pela tarefa do Agendador
# "Sistema Rise - Varredura das lojas do PC", sabado 08:00. Roda o `npm run worker:pc`, que varre so essas lojas, grava na
# VPS e termina sozinho.
#
# Por que este involucro e nao o node direto: o PC do dono suspende sozinho e a suspensao derruba a varredura no meio
# (a Unitel em 30/09/2026). O SetThreadExecutionState pede ao Windows que nao durma ENQUANTO este processo vive; ao sair,
# o pedido acaba junto. A tela pode apagar (so o sistema fica acordado).

# "Continue", e nao "Stop": no PowerShell 5.1 a linha que o node escreve no stderr, redirecionada para o log, viraria erro
# e encerraria a varredura.
$ErrorActionPreference = "Continue"
$pasta = Split-Path -Parent $PSScriptRoot
Set-Location $pasta

$logs = Join-Path $pasta "dados\logs"
New-Item -ItemType Directory -Force $logs | Out-Null
$log = Join-Path $logs "worker-pc-agendado.log"

Add-Type -Namespace Rise -Name Energia -MemberDefinition @'
[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);
'@
# ES_CONTINUOUS (0x80000000) | ES_SYSTEM_REQUIRED (0x00000001)
[void][Rise.Energia]::SetThreadExecutionState([uint32]"0x80000001")

try {
  "[$(Get-Date -Format 'dd/MM/yyyy HH:mm:ss')] inicio da varredura das lojas do PC" | Add-Content $log
  & node scripts/worker-pc.js *>> $log
  "[$(Get-Date -Format 'dd/MM/yyyy HH:mm:ss')] fim (codigo $LASTEXITCODE)" | Add-Content $log
  exit $LASTEXITCODE
} finally {
  [void][Rise.Energia]::SetThreadExecutionState([uint32]"0x80000000")
}
