"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/**
 * Um campo de digitar cujo valor vive na URL (a busca e o periodo das listas). O texto fica aqui enquanto a pessoa digita e vai
 * para o endereco quando ela para; o endereco que muda por fora (um numero do topo, o Voltar do navegador) troca o texto.
 *
 * O dificil e separar os dois: a resposta de uma digitacao ANTERIOR tambem muda o endereco, e adota-la comeria as letras
 * digitadas desde entao. Por isso `enviados` guarda o que este campo mandou e ainda nao voltou.
 *
 * `vale(texto)`: o que ja pode ir para o endereco ("0002-12-18" e uma data pela metade). `desfazer` volta ao ultimo que valeu.
 */
export default function useFiltroNaUrl({ parametro, inicial, espera = 300, vale = () => true, scroll = true }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const endereco = searchParams.toString();
  const naUrl = searchParams.get(parametro) ?? "";

  const [texto, setTexto] = useState(inicial);
  const [porEnviar, setPorEnviar] = useState(null);
  const [enviados, setEnviados] = useState([]);
  const [visto, setVisto] = useState({ endereco, valor: naUrl });

  if (endereco !== visto.endereco) {
    setVisto({ endereco, valor: naUrl });
    const eco = enviados.lastIndexOf(naUrl);
    if (eco >= 0) {
      setEnviados(enviados.slice(eco + 1));
    } else if (naUrl !== visto.valor) {
      setTexto(naUrl);
      setPorEnviar(null);
      setEnviados([]);
    } else if (enviados.length > 0 && porEnviar === null) {
      // Outro filtro navegou por cima do envio deste: o texto esta no campo e nao no endereco, entao vai de novo.
      setPorEnviar(texto);
    }
  }

  const podeEnviar = porEnviar !== null && vale(porEnviar);
  useEffect(() => {
    if (!podeEnviar) return;
    const relogio = setTimeout(() => {
      setPorEnviar(null);
      if (porEnviar === naUrl && enviados.length === 0) return;
      // Parte do endereco de agora: os outros filtros continuam. A pagina valia para a lista anterior.
      const params = new URLSearchParams(endereco);
      if (porEnviar) params.set(parametro, porEnviar);
      else params.delete(parametro);
      params.delete("pagina");
      const query = params.toString();
      setEnviados([...enviados, porEnviar]);
      router.push(query ? `${pathname}?${query}` : pathname, { scroll });
    }, espera);
    return () => clearTimeout(relogio);
  }, [podeEnviar, porEnviar, naUrl, enviados, endereco, parametro, pathname, router, espera, scroll]);

  function mudar(valor) {
    setTexto(valor);
    setPorEnviar(valor);
  }
  function desfazer() {
    // O ultimo enviado pode ainda nao ter chegado ao endereco: voltar ao que esta nele mostraria um filtro que ja nao vale.
    setTexto(enviados.at(-1) ?? naUrl);
    setPorEnviar(null);
  }
  return { texto, mudar, desfazer };
}
