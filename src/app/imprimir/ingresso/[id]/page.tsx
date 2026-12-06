import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getEmpresa } from "@/lib/supabase/contratos";
import { parseTicketSize } from "@/lib/print-ingresso";
import { carregarTickets } from "../carregar";
import { TicketPrint } from "./TicketPrint";

export default async function ImprimirIngressoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ w?: string; t?: string; auto?: string }>;
}) {
  const { id } = await params;
  const { w, t, auto } = await searchParams;

  const supabase = await createClient();
  const [tickets, empresa] = await Promise.all([carregarTickets(supabase, [id]), getEmpresa(supabase)]);

  if (tickets.length === 0) notFound();

  return (
    <TicketPrint
      tickets={tickets}
      empresaNome={empresa.nome}
      empresaCnpj={empresa.cnpj}
      width={w === "58" ? "58" : "80"}
      size={parseTicketSize(t)}
      auto={auto === "1"}
    />
  );
}
