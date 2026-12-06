"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { CupomAplicaA, RegraReentrada, TipoDescontoCupom } from "@/types";
import { exigirPermissao } from "@/lib/auth/acesso-atual";
import { hojeBR } from "@/lib/datas-br";
import { createAdminClient } from "@/lib/supabase/admin";
import { enviarEmailDoPedido, enviarEmailRemarcacao } from "@/lib/venda-online/servidor";

export interface TipoIngressoInput {
  nome: string;
  descricao: string;
  valor: number;
  validade: string;
  regraReentrada: RegraReentrada;
  semExpiracao: boolean;
  disponivelOnline: boolean;
  ativo: boolean;
}

function revalidate() {
  revalidatePath("/bilheteria");
  revalidatePath("/configuracoes");
}

function validar(input: TipoIngressoInput): string | null {
  if (!input.nome.trim()) return "Informe o nome do tipo de ingresso.";
  if (!Number.isFinite(input.valor) || input.valor < 0) return "Informe um valor válido.";
  return null;
}

export async function createTipoIngresso(input: TipoIngressoInput) {
  const negado = await exigirPermissao("tipos_ingresso.criar");
  if (negado) return { error: negado.error };
  const invalido = validar(input);
  if (invalido) return { error: invalido };

  const supabase = await createClient();
  const { error } = await supabase.from("tipos_ingresso").insert({
    nome: input.nome.trim(),
    descricao: input.descricao.trim() || null,
    valor: input.valor,
    validade: input.semExpiracao ? "Sem expiração" : input.validade.trim() || "1 dia",
    regra_reentrada: input.semExpiracao ? "ilimitado" : input.regraReentrada,
    sem_expiracao: input.semExpiracao,
    disponivel_online: input.disponivelOnline,
    ativo: input.ativo,
  });
  if (error) return { error: error.message };
  revalidate();
  return { success: true };
}

export async function updateTipoIngresso(id: string, input: TipoIngressoInput) {
  const negado = await exigirPermissao("tipos_ingresso.editar");
  if (negado) return { error: negado.error };
  const invalido = validar(input);
  if (invalido) return { error: invalido };

  const supabase = await createClient();
  const { error } = await supabase
    .from("tipos_ingresso")
    .update({
      nome: input.nome.trim(),
      descricao: input.descricao.trim() || null,
      valor: input.valor,
      validade: input.semExpiracao ? "Sem expiração" : input.validade.trim() || "1 dia",
      regra_reentrada: input.semExpiracao ? "ilimitado" : input.regraReentrada,
      sem_expiracao: input.semExpiracao,
      disponivel_online: input.disponivelOnline,
      ativo: input.ativo,
    })
    .eq("id", id);
  if (error) return { error: error.message };
  revalidate();
  return { success: true };
}

export async function setTipoIngressoAtivo(id: string, ativo: boolean) {
  const negado = await exigirPermissao("tipos_ingresso.editar");
  if (negado) return { error: negado.error };
  const supabase = await createClient();
  const { error } = await supabase.from("tipos_ingresso").update({ ativo }).eq("id", id);
  if (error) return { error: error.message };
  revalidate();
  return { success: true };
}

export async function excluirTipoIngresso(id: string) {
  const negado = await exigirPermissao("tipos_ingresso.excluir");
  if (negado) return { error: negado.error };
  const supabase = await createClient();
  const { error } = await supabase.from("tipos_ingresso").delete().eq("id", id);
  if (error) {
    if (error.code === "23503") {
      return { error: "Este tipo já tem ingressos vendidos vinculados e não pode ser excluído. Desative-o em vez de excluir." };
    }
    return { error: error.message };
  }
  revalidate();
  return { success: true };
}

const FORMAS_PAGAMENTO = ["Dinheiro", "Pix", "Cartão de débito", "Cartão de crédito"];

export interface IngressoVendido {
  id: string;
  numero: string;
  codigo: string;
  valor: number;
  valorDesconto: number;
  dataUtilizacao: string;
  semExpiracao: boolean;
}

export async function venderIngresso(params: {
  tipoId: string;
  comprador: string;
  dataUtilizacao: string;
  formaPagamento: string;
  cupomCodigo?: string;
  quantidade?: number;
}): Promise<{ error: string } | { ingressos: IngressoVendido[] }> {
  const negado = await exigirPermissao("ingressos.criar");
  if (negado) return { error: negado.error };
  const quantidade = params.quantidade ?? 1;
  if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 50) {
    return { error: "A quantidade de ingressos deve ser entre 1 e 50." };
  }
  if (!params.tipoId) return { error: "Selecione o tipo de ingresso." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.dataUtilizacao)) return { error: "Informe a data de utilização." };
  if (!FORMAS_PAGAMENTO.includes(params.formaPagamento)) return { error: "Selecione a forma de pagamento." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("vender_ingresso", {
    p_tipo_id: params.tipoId,
    p_comprador: params.comprador.trim() || null,
    p_data_utilizacao: params.dataUtilizacao,
    p_forma_pagamento: params.formaPagamento,
    p_cupom_codigo: params.cupomCodigo?.trim() || null,
    p_quantidade: quantidade,
  });
  if (error || !Array.isArray(data) || data.length === 0) {
    return { error: error?.message ?? "Não foi possível emitir o ingresso." };
  }

  revalidate();
  revalidatePath("/caixa");
  const linhas = data as {
    id: string;
    numero: string;
    codigo: string;
    valor: number;
    valor_desconto: number;
    data_utilizacao: string;
    sem_expiracao: boolean;
  }[];
  return {
    ingressos: linhas.map((l) => ({
      id: l.id,
      numero: l.numero,
      codigo: l.codigo,
      valor: Number(l.valor),
      valorDesconto: Number(l.valor_desconto),
      dataUtilizacao: l.data_utilizacao,
      semExpiracao: l.sem_expiracao,
    })),
  };
}

export async function cancelarIngresso(id: string) {
  const negado = await exigirPermissao("ingressos.cancelar");
  if (negado) return { error: negado.error };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancelar_ingresso", { p_ingresso_id: id });
  if (error) return { error: error.message };

  revalidate();
  revalidatePath("/caixa");
  return { success: true };
}

/**
 * Diferente de `cancelarIngresso` (mantém o registro no histórico como
 * "Cancelado", exige caixa aberto pro estorno): isto apaga a venda de vez,
 * como se nunca tivesse acontecido — inclusive já utilizados, cancelados ou
 * de dias anteriores. Sem restrição de status/data de propósito: quem tem a
 * permissão `ingressos.excluir` (só quem o próprio usuário liberar no grupo
 * de acesso — ver Configurações > Grupos e Permissões) decide quando usar.
 * Apaga também os acessos vinculados antes do ingresso, pra não esbarrar na
 * FK (um ingresso "Utilizado" sempre tem pelo menos um acesso registrado).
 */
export async function excluirIngresso(id: string) {
  const negado = await exigirPermissao("ingressos.excluir");
  if (negado) return { error: negado.error };
  const supabase = await createClient();

  const { data: ingresso } = await supabase.from("ingressos").select("id").eq("id", id).maybeSingle();
  if (!ingresso) return { error: "Ingresso não encontrado." };

  const { error: acessoError } = await supabase.from("acessos").delete().eq("ingresso_id", id);
  if (acessoError) return { error: acessoError.message };

  const { error: pagamentoError } = await supabase.from("pagamentos").delete().eq("ingresso_id", id);
  if (pagamentoError) return { error: pagamentoError.message };

  const { error } = await supabase.from("ingressos").delete().eq("id", id);
  if (error) return { error: error.message };

  revalidate();
  revalidatePath("/caixa");
  revalidatePath("/controle-acesso");
  return { success: true };
}

/**
 * Volta um ingresso já utilizado (ou cancelado/expirado) pra "Disponível",
 * como se nunca tivesse sido validado na catraca — pra testes, ou quando o
 * pagamento de uma passagem não se confirmou e precisa liberar a entrada de
 * novo sem gerar outro ingresso. Apaga os acessos "Autorizado" vinculados
 * (senão o painel de Controle de Acesso continuaria contando uma entrada que
 * tecnicamente não aconteceu mais).
 */
export async function reativarIngresso(id: string) {
  const negado = await exigirPermissao("ingressos.reativar");
  if (negado) return { error: negado.error };
  const supabase = await createClient();

  const { data: ingresso } = await supabase.from("ingressos").select("status").eq("id", id).maybeSingle();
  if (!ingresso) return { error: "Ingresso não encontrado." };
  if (ingresso.status === "Disponível") return { error: "Este ingresso já está disponível." };

  const { error: acessoError } = await supabase.from("acessos").delete().eq("ingresso_id", id);
  if (acessoError) return { error: acessoError.message };

  const { error } = await supabase.from("ingressos").update({ status: "Disponível", utilizado_em: null }).eq("id", id);
  if (error) return { error: error.message };

  revalidate();
  revalidatePath("/controle-acesso");
  return { success: true };
}

/**
 * Corrige a forma de pagamento de um ingresso já vendido (ex: o operador
 * marcou "Dinheiro" e o cliente pagou no Pix). Troca a forma em todos os
 * lançamentos de `pagamentos` do ingresso — o valor e o caixa continuam os
 * mesmos, então o fechamento e os relatórios passam a somar na forma certa.
 * Com pagamento dividido, a venda inteira daquele ingresso passa para a forma nova.
 *
 * Só enquanto o caixa da venda estiver aberto: num caixa já fechado o
 * dinheiro esperado ficou gravado no fechamento e deixaria de bater. Para
 * corrigir uma venda de caixa fechado, reabra o caixa antes.
 */
export async function alterarFormaPagamento(id: string, novaForma: string) {
  const negado = await exigirPermissao("ingressos.alterar_pagamento");
  if (negado) return { error: negado.error };
  if (!FORMAS_PAGAMENTO.includes(novaForma)) return { error: "Selecione a forma de pagamento." };

  const supabase = await createClient();
  const { data: ingresso } = await supabase
    .from("ingressos")
    .select("id, status, valor, forma_pagamento, pedido_online_id, cortesia_mes")
    .eq("id", id)
    .maybeSingle();
  if (!ingresso) return { error: "Ingresso não encontrado." };
  if (ingresso.pedido_online_id) return { error: "Ingresso comprado online: o pagamento foi feito pela Asaas e não pode ser alterado aqui." };
  if (ingresso.cortesia_mes || Number(ingresso.valor) <= 0) return { error: "Este ingresso não teve pagamento." };
  if (ingresso.status === "Cancelado") return { error: "Ingresso cancelado: o pagamento já foi estornado." };
  if (ingresso.forma_pagamento === novaForma) return { error: "O ingresso já está com essa forma de pagamento." };

  const { data: pagamentos, error: pagError } = await supabase
    .from("pagamentos")
    .select("id, caixa_id")
    .eq("ingresso_id", id)
    .gt("valor", 0);
  if (pagError) return { error: pagError.message };
  if (!pagamentos || pagamentos.length === 0) return { error: "Não foi encontrado o lançamento de pagamento deste ingresso." };

  const caixaIds = Array.from(new Set(pagamentos.map((p) => p.caixa_id as string | null).filter((c): c is string => !!c)));
  if (caixaIds.length > 0) {
    const { data: caixas, error: caixaError } = await supabase.from("caixas").select("numero, status").in("id", caixaIds);
    if (caixaError) return { error: caixaError.message };
    const fechado = (caixas ?? []).find((c) => c.status !== "Aberto");
    if (fechado) {
      return { error: `O caixa ${fechado.numero} desta venda já foi fechado. Reabra o caixa para alterar a forma de pagamento.` };
    }
  }

  const { error: updPagError } = await supabase
    .from("pagamentos")
    .update({ forma_pagamento: novaForma })
    .in(
      "id",
      pagamentos.map((p) => p.id as string),
    );
  if (updPagError) return { error: updPagError.message };

  const { error } = await supabase.from("ingressos").update({ forma_pagamento: novaForma }).eq("id", id);
  if (error) return { error: error.message };

  revalidate();
  revalidatePath("/caixa");
  revalidatePath("/financeiro");
  revalidatePath("/relatorios");
  return { success: true };
}

// ---------------------------------------------------------------------------
// Cupons de desconto
// ---------------------------------------------------------------------------

export interface CupomInput {
  codigo: string;
  descricao: string;
  tipoDesconto: TipoDescontoCupom;
  valor: number;
  ativo: boolean;
  validade: string;
  limiteUsos: string;
  aplicaA: CupomAplicaA;
  /** Em plano: "" = todas as mensalidades, ou o número das primeiras com desconto. */
  mesesDesconto: string;
}

function validarCupomInput(input: CupomInput): string | null {
  if (!input.codigo.trim()) return "Informe o código do cupom.";
  if (!Number.isFinite(input.valor) || input.valor <= 0) return "Informe um valor de desconto maior que zero.";
  if (input.tipoDesconto === "percentual" && input.valor > 100) return "O desconto percentual não pode passar de 100%.";
  if (input.validade && !/^\d{4}-\d{2}-\d{2}$/.test(input.validade)) return "Data de validade inválida.";
  if (input.limiteUsos && (!Number.isInteger(Number(input.limiteUsos)) || Number(input.limiteUsos) <= 0)) {
    return "O limite de usos deve ser um número inteiro maior que zero.";
  }
  if (!["ingressos", "planos", "ambos"].includes(input.aplicaA)) return "Escolha para que o cupom vale.";
  if (input.mesesDesconto && (!Number.isInteger(Number(input.mesesDesconto)) || Number(input.mesesDesconto) <= 0)) {
    return "O número de mensalidades com desconto deve ser um inteiro maior que zero.";
  }
  return null;
}

function cupomRow(input: CupomInput) {
  return {
    codigo: input.codigo.trim().toUpperCase(),
    descricao: input.descricao.trim() || null,
    tipo_desconto: input.tipoDesconto,
    valor: input.valor,
    ativo: input.ativo,
    validade: input.validade || null,
    limite_usos: input.limiteUsos ? Number(input.limiteUsos) : null,
    aplica_a: input.aplicaA,
    // Só faz sentido em plano; cupom só de ingresso não guarda meses.
    meses_desconto: input.aplicaA !== "ingressos" && input.mesesDesconto ? Number(input.mesesDesconto) : null,
  };
}

export async function criarCupom(input: CupomInput) {
  const negado = await exigirPermissao("cupons_desconto.criar");
  if (negado) return { error: negado.error };
  const invalido = validarCupomInput(input);
  if (invalido) return { error: invalido };

  const supabase = await createClient();
  const { error } = await supabase.from("cupons_desconto").insert(cupomRow(input));
  if (error) {
    if (error.code === "23505") return { error: "Já existe um cupom com este código." };
    return { error: error.message };
  }
  revalidate();
  return { success: true };
}

export async function atualizarCupom(id: string, input: CupomInput) {
  const negado = await exigirPermissao("cupons_desconto.editar");
  if (negado) return { error: negado.error };
  const invalido = validarCupomInput(input);
  if (invalido) return { error: invalido };

  const supabase = await createClient();
  const { error } = await supabase.from("cupons_desconto").update(cupomRow(input)).eq("id", id);
  if (error) {
    if (error.code === "23505") return { error: "Já existe um cupom com este código." };
    return { error: error.message };
  }
  revalidate();
  return { success: true };
}

export async function setCupomAtivo(id: string, ativo: boolean) {
  const negado = await exigirPermissao("cupons_desconto.editar");
  if (negado) return { error: negado.error };
  const supabase = await createClient();
  const { error } = await supabase.from("cupons_desconto").update({ ativo }).eq("id", id);
  if (error) return { error: error.message };
  revalidate();
  return { success: true };
}

export async function excluirCupom(id: string) {
  const negado = await exigirPermissao("cupons_desconto.excluir");
  if (negado) return { error: negado.error };
  const supabase = await createClient();
  const { error } = await supabase.from("cupons_desconto").delete().eq("id", id);
  if (error) {
    if (error.code === "23503") {
      return {
        error: "Este cupom já foi usado (em venda de ingresso ou em plano de associado) e não pode ser excluído. Desative-o em vez de excluir.",
      };
    }
    return { error: error.message };
  }
  revalidate();
  return { success: true };
}

/**
 * Confere um cupom sem consumir uso — só para mostrar o preço com desconto
 * na tela antes de confirmar a venda. A validação "de verdade" (que soma ao
 * contador de usos) acontece dentro de vender_ingresso, na hora da venda.
 */
export async function validarCupom(
  codigo: string,
  valorBase: number,
): Promise<{ error: string } | { valorDesconto: number; valorFinal: number }> {
  const negado = await exigirPermissao("ingressos.criar");
  if (negado) return { error: negado.error };
  if (!codigo.trim()) return { error: "Informe o código do cupom." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cupons_desconto")
    .select("tipo_desconto, valor, ativo, validade, limite_usos, usos, aplica_a")
    .ilike("codigo", codigo.trim())
    .maybeSingle();
  if (error) return { error: error.message };
  if (!data) return { error: "Cupom não encontrado." };
  if (!data.ativo) return { error: "Este cupom não está mais ativo." };
  if (data.aplica_a === "planos") return { error: "Este cupom vale só para planos de associado, não para ingressos." };
  if (data.validade && data.validade < hojeBR()) return { error: "Este cupom expirou." };
  if (data.limite_usos !== null && data.usos >= data.limite_usos) return { error: "Este cupom atingiu o limite de usos." };

  const desconto =
    data.tipo_desconto === "percentual" ? Math.round(valorBase * (Number(data.valor) / 100) * 100) / 100 : Math.min(Number(data.valor), valorBase);

  return { valorDesconto: desconto, valorFinal: valorBase - desconto };
}

/** Escolhe qual tipo de ingresso é emitido na cortesia mensal dos associados (null desliga o resgate). */
export async function definirTipoCortesia(tipoId: string | null) {
  const negado = await exigirPermissao("tipos_ingresso.editar");
  if (negado) return { error: negado.error };
  const supabase = await createClient();
  const { error } = await supabase.from("empresa").update({ cortesia_tipo_id: tipoId }).eq("id", true);
  if (error) return { error: error.message };
  revalidatePath("/configuracoes");
  return { success: true };
}

export interface IngressoVendidoDoTipo extends IngressoVendido {
  tipoId: string;
}

type LinhaIngressoRpc = {
  id: string;
  numero: string;
  codigo: string;
  tipo_id: string;
  valor: number;
  valor_desconto: number;
  data_utilizacao: string;
  sem_expiracao: boolean;
};

/** Venda paga com mais de uma forma: tudo numa transação (supabase/venda_pagamento_dividido.sql). */
async function venderComPagamentoDividido(
  itens: { tipoId: string; quantidade: number }[],
  params: { comprador: string; dataUtilizacao: string; cupomCodigo?: string; pagamentos: { forma: string; valor: number }[] },
): Promise<{ error: string } | { ingressos: IngressoVendidoDoTipo[] }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("vender_ingressos_pagamento_dividido", {
    p_itens: itens.map((i) => ({ tipo_id: i.tipoId, quantidade: i.quantidade })),
    p_comprador: params.comprador.trim() || null,
    p_data_utilizacao: params.dataUtilizacao,
    p_pagamentos: params.pagamentos.map((p) => ({ forma: p.forma, valor: Math.round(p.valor * 100) / 100 })),
    p_cupom_codigo: params.cupomCodigo?.trim() || null,
  });
  if (error || !Array.isArray(data) || data.length === 0) {
    if (error?.code === "PGRST202") {
      return { error: "O pagamento dividido ainda não foi ativado no banco (rode supabase/venda_pagamento_dividido.sql)." };
    }
    return { error: error?.message ?? "Não foi possível emitir os ingressos." };
  }

  revalidate();
  revalidatePath("/caixa");
  return {
    ingressos: (data as LinhaIngressoRpc[]).map((l) => ({
      id: l.id,
      numero: l.numero,
      codigo: l.codigo,
      tipoId: l.tipo_id,
      valor: Number(l.valor),
      valorDesconto: Number(l.valor_desconto),
      dataUtilizacao: l.data_utilizacao,
      semExpiracao: l.sem_expiracao,
    })),
  };
}

/**
 * Venda com um ou mais tipos de ingresso (Ctrl + clique na Bilheteria). Um tipo
 * só usa a mesma função de sempre; vários tipos usam `vender_ingressos_varios`,
 * que emite tudo na mesma transação — se qualquer parte falhar, nada é
 * emitido nem cobrado.
 */
export async function venderIngressos(params: {
  itens: { tipoId: string; quantidade: number }[];
  comprador: string;
  dataUtilizacao: string;
  formaPagamento: string;
  cupomCodigo?: string;
  /** Pagamento dividido (2+ formas). Quando informado, `formaPagamento` é ignorada. */
  pagamentos?: { forma: string; valor: number }[];
}): Promise<{ error: string } | { ingressos: IngressoVendidoDoTipo[] }> {
  const negado = await exigirPermissao("ingressos.criar");
  if (negado) return { error: negado.error };

  const itens = params.itens.filter((i) => i.tipoId && i.quantidade > 0);
  if (itens.length === 0) return { error: "Selecione o tipo de ingresso." };
  if (new Set(itens.map((i) => i.tipoId)).size !== itens.length) return { error: "Tipo de ingresso repetido na venda." };
  if (itens.some((i) => !Number.isInteger(i.quantidade))) return { error: "Quantidade inválida." };
  const total = itens.reduce((s, i) => s + i.quantidade, 0);
  if (total < 1 || total > 50) return { error: "A venda deve ter entre 1 e 50 ingressos no total." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.dataUtilizacao)) return { error: "Informe a data de utilização." };

  if ((params.pagamentos?.length ?? 0) >= 2) {
    const partes = params.pagamentos!;
    if (partes.some((p) => !FORMAS_PAGAMENTO.includes(p.forma))) return { error: "Selecione a forma de cada parte do pagamento." };
    if (new Set(partes.map((p) => p.forma)).size !== partes.length) return { error: "Cada forma de pagamento só pode aparecer uma vez." };
    if (partes.some((p) => !Number.isFinite(p.valor) || p.valor <= 0)) {
      return { error: "Cada parte do pagamento precisa de um valor maior que zero." };
    }
    return venderComPagamentoDividido(itens, { ...params, pagamentos: partes });
  }
  if (!FORMAS_PAGAMENTO.includes(params.formaPagamento)) return { error: "Selecione a forma de pagamento." };

  if (itens.length === 1) {
    const result = await venderIngresso({ ...params, tipoId: itens[0].tipoId, quantidade: itens[0].quantidade });
    if ("error" in result) return result;
    return { ingressos: result.ingressos.map((i) => ({ ...i, tipoId: itens[0].tipoId })) };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("vender_ingressos_varios", {
    p_itens: itens.map((i) => ({ tipo_id: i.tipoId, quantidade: i.quantidade })),
    p_comprador: params.comprador.trim() || null,
    p_data_utilizacao: params.dataUtilizacao,
    p_forma_pagamento: params.formaPagamento,
    p_cupom_codigo: params.cupomCodigo?.trim() || null,
  });
  if (error || !Array.isArray(data) || data.length === 0) {
    if (error?.code === "PGRST202") {
      return { error: "A venda de vários tipos ainda não foi ativada no banco (rode supabase/venda_varios_tipos.sql)." };
    }
    return { error: error?.message ?? "Não foi possível emitir os ingressos." };
  }

  revalidate();
  revalidatePath("/caixa");
  const linhas = data as {
    id: string;
    numero: string;
    codigo: string;
    tipo_id: string;
    valor: number;
    valor_desconto: number;
    data_utilizacao: string;
    sem_expiracao: boolean;
  }[];
  return {
    ingressos: linhas.map((l) => ({
      id: l.id,
      numero: l.numero,
      codigo: l.codigo,
      tipoId: l.tipo_id,
      valor: Number(l.valor),
      valorDesconto: Number(l.valor_desconto),
      dataUtilizacao: l.data_utilizacao,
      semExpiracao: l.sem_expiracao,
    })),
  };
}

/** Reenvia o e-mail com o link dos ingressos de um pedido online pago. */
export async function reenviarEmailPedidoOnline(pedidoId: string): Promise<{ error: string } | { success: true }> {
  const negado = await exigirPermissao("ingressos.criar");
  if (negado) return { error: negado.error };
  // Service role: a equipe só lê `pedidos_online`; a data do envio é gravada pelo servidor.
  const envio = await enviarEmailDoPedido(createAdminClient(), pedidoId);
  if ("error" in envio) return { error: envio.error };
  revalidate();
  return { success: true };
}

// ---------------------------------------------------------------------------
// Remarcar a data de utilização (imprevistos: o parque não abriu na data)
// ---------------------------------------------------------------------------

export interface ResultadoRemarcacao {
  quantidade: number;
  emailsEnviados: number;
  falhasEmail: string[];
}

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Chama remarcar_ingressos (tudo ou nada) e avisa por e-mail os compradores online afetados. */
async function executarRemarcacao(
  ingressoIds: string[],
  novaData: string,
  motivo: string,
): Promise<{ error: string } | ResultadoRemarcacao> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("remarcar_ingressos", {
    p_ingresso_ids: ingressoIds,
    p_nova_data: novaData,
    p_motivo: motivo.trim() || null,
  });
  if (error) {
    if (error.code === "PGRST202") return { error: "A remarcação ainda não foi ativada no banco (rode supabase/remarcar_ingressos.sql)." };
    return { error: error.message };
  }

  const afetados = (data ?? []) as { pedido_online_id: string | null; data_anterior: string; quantidade: number }[];
  const admin = createAdminClient();
  let emailsEnviados = 0;
  const falhasEmail: string[] = [];
  for (const p of afetados) {
    if (!p.pedido_online_id) continue;
    const envio = await enviarEmailRemarcacao(admin, {
      pedidoId: p.pedido_online_id,
      dataAnterior: p.data_anterior,
      quantidade: p.quantidade,
      motivo: motivo.trim() || undefined,
    });
    if ("ok" in envio) emailsEnviados++;
    else falhasEmail.push(envio.error);
  }

  revalidate();
  revalidatePath("/controle-acesso");
  return { quantidade: ingressoIds.length, emailsEnviados, falhasEmail };
}

/** Remarca ingressos escolhidos (ação "Alterar data" na lista de ingressos). */
export async function remarcarIngressos(params: { ingressoIds: string[]; novaData: string; motivo: string }) {
  const negado = await exigirPermissao("ingressos.alterar_data");
  if (negado) return { error: negado.error };
  if (!DATA_ISO.test(params.novaData)) return { error: "Escolha a nova data." };
  if (params.ingressoIds.length === 0) return { error: "Nenhum ingresso selecionado." };
  return executarRemarcacao(params.ingressoIds, params.novaData, params.motivo);
}

/** Remarca todos os ingressos ainda disponíveis de um pedido online. */
export async function remarcarPedidoOnline(params: { pedidoId: string; novaData: string; motivo: string }) {
  const negado = await exigirPermissao("ingressos.alterar_data");
  if (negado) return { error: negado.error };
  if (!DATA_ISO.test(params.novaData)) return { error: "Escolha a nova data." };

  const supabase = await createClient();
  const { data } = await supabase
    .from("ingressos")
    .select("id")
    .eq("pedido_online_id", params.pedidoId)
    .eq("status", "Disponível")
    .eq("sem_expiracao", false);
  const ids = (data ?? []).map((i) => i.id as string);
  if (ids.length === 0) return { error: "Este pedido não tem ingressos disponíveis para remarcar." };
  return executarRemarcacao(ids, params.novaData, params.motivo);
}

/** Quantos ingressos ainda não usados (com data) existem para o dia — balcão e online. */
export async function contarIngressosDoDia(data: string): Promise<{ error: string } | { quantidade: number }> {
  const negado = await exigirPermissao("venda_online.visualizar", "ingressos.alterar_data");
  if (negado) return { error: negado.error };
  if (!DATA_ISO.test(data)) return { error: "Data inválida." };
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("ingressos")
    .select("id", { count: "exact", head: true })
    .eq("data_utilizacao", data)
    .eq("status", "Disponível")
    .eq("sem_expiracao", false);
  if (error) return { error: error.message };
  return { quantidade: count ?? 0 };
}

/** O parque não abriu: remarca todos os ingressos não usados do dia para outra data. */
export async function remarcarDia(params: { dataAnterior: string; novaData: string; motivo: string }) {
  const negado = await exigirPermissao("ingressos.alterar_data");
  if (negado) return { error: negado.error };
  if (!DATA_ISO.test(params.dataAnterior) || !DATA_ISO.test(params.novaData)) return { error: "Escolha a nova data." };
  if (params.dataAnterior === params.novaData) return { error: "Escolha uma data diferente." };

  const supabase = await createClient();
  const { data } = await supabase
    .from("ingressos")
    .select("id")
    .eq("data_utilizacao", params.dataAnterior)
    .eq("status", "Disponível")
    .eq("sem_expiracao", false);
  const ids = (data ?? []).map((i) => i.id as string);
  if (ids.length === 0) return { quantidade: 0, emailsEnviados: 0, falhasEmail: [] } satisfies ResultadoRemarcacao;
  return executarRemarcacao(ids, params.novaData, params.motivo);
}
