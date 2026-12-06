"use client";

import { useEffect } from "react";
import { QRCodeSVG } from "qrcode.react";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/utils";
import type { TicketSize } from "@/lib/print-ingresso";

export interface TicketData {
  numero: string;
  codigo: string;
  tipo: string;
  comprador: string;
  dataUtilizacao: string;
  valor: number;
  formaPagamento: string | null;
  regraReentrada: "unica" | "reentrada" | "ilimitado";
  semExpiracao: boolean;
  emitidoEm: string;
}

const REGRA_TEXTO: Record<TicketData["regraReentrada"], string> = {
  unica: "Entrada única.",
  reentrada: "Permite reentrada no mesmo dia.",
  ilimitado: "Acesso ilimitado no dia.",
};

/**
 * Medidas de cada tamanho. "grande" é o layout original. Os menores reduzem
 * fontes, QR Code e espaçamentos (o cupom sai mais curto e gasta menos papel);
 * o QR Code fica sempre com pelo menos 22 mm para a catraca ler sem esforço.
 * O espaço final (`rodapeMm`) é a sobra antes da guilhotina da impressora.
 */
const TAMANHOS: Record<TicketSize, { fonte: number; qr: { "80": number; "58": number }; espaco: number; rodapeMm: number }> = {
  grande: { fonte: 1, qr: { "80": 46, "58": 34 }, espaco: 3, rodapeMm: 12 },
  medio: { fonte: 0.85, qr: { "80": 34, "58": 28 }, espaco: 2, rodapeMm: 10 },
  pequeno: { fonte: 0.72, qr: { "80": 26, "58": 22 }, espaco: 1.2, rodapeMm: 8 },
};

export function TicketPrint({
  tickets,
  empresaNome,
  empresaCnpj,
  width,
  size = "grande",
  auto,
}: {
  tickets: TicketData[];
  empresaNome: string;
  empresaCnpj: string;
  width: "80" | "58";
  size?: TicketSize;
  auto: boolean;
}) {
  // Área imprimível típica: 72mm no papel de 80mm e 48mm no de 58mm.
  const larguraMm = width === "58" ? 48 : 72;
  const medida = TAMANHOS[size];
  const qrMm = medida.qr[width];
  const fs = (px: number) => `${Math.round(px * medida.fonte * 10) / 10}px`;
  const esp = `${medida.espaco}mm`;
  const compacto = size === "pequeno";

  useEffect(() => {
    if (!auto) return;
    const notificar = () => {
      if (window.parent !== window) window.parent.postMessage("ingresso-impresso", window.location.origin);
    };
    window.addEventListener("afterprint", notificar);
    // Espera o QR Code renderizar antes de abrir o diálogo de impressão.
    const timer = setTimeout(() => window.print(), 400);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("afterprint", notificar);
    };
  }, [auto]);

  const divisor = <div style={{ borderTop: "1px dashed #000", margin: `${esp} 0` }} />;

  return (
    <div className="min-h-screen bg-gray-100 py-6 print:min-h-0 print:bg-white print:py-0">
      <style>{`@page { margin: 0; } @media print { html, body { background: #fff !important; } }`}</style>

      <div className="mb-4 flex justify-center gap-2 print:hidden">
        <button
          onClick={() => window.print()}
          className="rounded-[4px] bg-primary-600 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-700"
        >
          Imprimir
        </button>
      </div>

      {tickets.map((ticket, indice) => (
        <div
          key={ticket.numero}
          className="mx-auto mb-4 bg-white p-0 text-black shadow-sm print:mb-0 print:shadow-none"
          style={{
            width: `${larguraMm}mm`,
            fontFamily: "Arial, Helvetica, sans-serif",
            breakAfter: indice < tickets.length - 1 ? "page" : "auto",
          }}
        >
          <div style={{ padding: `${esp} 2mm ${medida.rodapeMm}mm`, textAlign: "center" }}>
            <p style={{ fontSize: fs(15), fontWeight: 700, textTransform: "uppercase", lineHeight: 1.2 }}>{empresaNome}</p>
            {empresaCnpj && <p style={{ fontSize: fs(10) }}>CNPJ {empresaCnpj}</p>}

            {divisor}

            {!compacto && <p style={{ fontSize: fs(11), letterSpacing: "1px" }}>INGRESSO</p>}
            <p style={{ fontSize: fs(16), fontWeight: 700, lineHeight: 1.2, margin: `${compacto ? 0 : 1}mm 0 ${esp}` }}>
              {ticket.tipo}
            </p>

            <div style={{ display: "flex", justifyContent: "center" }}>
              <QRCodeSVG
                value={ticket.codigo}
                size={200}
                level="M"
                marginSize={0}
                style={{ width: `${qrMm}mm`, height: `${qrMm}mm` }}
              />
            </div>

            <p style={{ fontSize: fs(15), fontWeight: 700, margin: `${esp} 0 ${compacto ? 0 : 1}mm` }}>{ticket.numero}</p>
            <p style={{ fontSize: fs(12) }}>{ticket.comprador}</p>

            {divisor}

            <div style={{ fontSize: fs(12), textAlign: "left", lineHeight: compacto ? 1.35 : 1.6 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>{ticket.semExpiracao ? "Validade" : "Válido em"}</span>
                <strong>{ticket.semExpiracao ? "Sem expiração" : formatDate(ticket.dataUtilizacao)}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Valor</span>
                <strong>{formatCurrency(ticket.valor)}</strong>
              </div>
              {ticket.formaPagamento && (
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>Pagamento</span>
                  <span>{ticket.formaPagamento}</span>
                </div>
              )}
            </div>

            {divisor}

            <p style={{ fontSize: fs(10), lineHeight: 1.4 }}>
              {!compacto && (
                <>
                  Apresente este QR Code na catraca.
                  <br />
                </>
              )}
              {ticket.semExpiracao
                ? "Acesso sempre liberado, sem data de validade."
                : `${REGRA_TEXTO[ticket.regraReentrada]} Válido somente na data indicada.`}
            </p>
            <p style={{ fontSize: fs(9), marginTop: compacto ? "1mm" : "2mm" }}>Emitido em {formatDateTime(ticket.emitidoEm)}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
