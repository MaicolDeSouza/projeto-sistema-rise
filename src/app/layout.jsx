import { Geist } from "next/font/google";
import { headers } from "next/headers";

import Sidebar from "@/components/Sidebar";
import CabecalhoFixoDasTabelas from "@/components/ui/CabecalhoFixoDasTabelas";
import TextoCortadoAoClicar from "@/components/ui/TextoCortadoAoClicar";
import TravaDaRolagem from "@/components/ui/TravaDaRolagem";
import { blocos } from "@/lib/blocos";
import { blocosOcultos, podeNo } from "@/lib/acessos/resolucao";
import { sessaoDeAcessos } from "@/lib/acessos/servidor";
import { contarAbertas } from "@/lib/atendimentoML/banco";
import { contagemReclamacoesLoja } from "@/lib/posVenda/reclamacoesLoja";
import { chaveDaSessao, lerOrdemDosCartoes } from "@/lib/ordemDosCartoes/banco";
import { sessaoDoRise } from "@/lib/sessao";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export const metadata = {
  title: "Sistema Rise",
  description: "Controle das operações da loja: anúncios, pedidos e estoque.",
};

export default async function RootLayout({ children }) {
  // Quem esta logado (o Remote-User que o login da VPS grava) para o rodape do menu e o botao Sair.
  const acesso = await sessaoDeAcessos();
  // A linha pequena do rodape mostra a funcao da pessoa (spec de Acessos, §5.6); o administrador pelo .env pode nao ter
  // usuario cadastrado.
  const funcao = acesso.usuario?.funcoes?.[0]?.funcao?.nome ?? (acesso.administrador ? "Administrador" : null);
  const sessao = { ...sessaoDoRise(await headers(), process.env), simulando: acesso.simulando, funcao };
  // Todo bloco que a pessoa nao ve some do menu (lancamento 2). O Painel nunca some: e a tela inicial de todos, e
  // mostra o aviso quando nada esta liberado.
  const hrefsOcultos = blocosOcultos(acesso.permissoes, blocos.map((bloco) => bloco.href).filter((href) => href !== "/"));
  // A ordem dos botoes do menu que a pessoa arrumou (09/11/2026, por usuario; sem ordem salva, a do Rise).
  const ordemDoMenu = await lerOrdemDosCartoes(chaveDaSessao(acesso), "menu");
  // O numero ao lado de "Canais de Venda": tudo o que espera resposta no Pos-venda (o tempo de resposta conta no ML, o
  // dono usa o numero do menu para responder rapido). So para quem tem a tela, e uma falha do banco nunca derruba o menu.
  const contadores = !hrefsOcultos.includes("/canais-de-venda") && podeNo(acesso.permissoes, "tela.atendimento", "ver")
    ? { "/canais-de-venda": await Promise.all([contarAbertas().catch(() => 0), contagemReclamacoesLoja().then((c) => c.ABERTA).catch(() => 0)]).then(([ml, loja]) => ml + loja) }
    : {};

  return (
    <html
      lang="pt-BR"
      className={`${geistSans.variable} h-full antialiased`}
    >
      <body className="min-h-full">
        <div className="flex min-h-screen flex-col lg:flex-row">
          <Sidebar sessao={sessao} hrefsOcultos={hrefsOcultos} ordemSalva={ordemDoMenu} contadores={contadores} />
          <main className="min-w-0 flex-1 px-4 py-6 lg:px-8 lg:py-8">
            {children}
          </main>
        </div>
        {/* Texto cortado com reticencias mostra o resto ao clique, em toda tela (pedido do dono em 23/10/2026). */}
        <TextoCortadoAoClicar />
        {/* Janela aberta: a tela de tras nao rola (pedido do dono em 23/10/2026). */}
        <TravaDaRolagem />
        {/* O cabecalho de toda tabela acompanha a rolagem (pedido do dono em 06/12/2026). */}
        <CabecalhoFixoDasTabelas />
      </body>
    </html>
  );
}
