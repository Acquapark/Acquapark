"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Modal, ModalHeader, ModalBody, ModalFooter } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Label, Select } from "@/components/ui/Field";
import { formatCurrency } from "@/lib/utils";
import type { Ingresso } from "@/types";
import { alterarFormaPagamento } from "@/app/(app)/bilheteria/actions";

const FORMAS = ["Dinheiro", "Pix", "Cartão de débito", "Cartão de crédito"];

/** Corrigir a forma de pagamento de um ingresso já vendido. */
export function AlterarPagamentoModal({ ingresso, onClose }: { ingresso: Ingresso; onClose: () => void }) {
  const router = useRouter();
  const atual = ingresso.formaPagamento ?? "";
  const [forma, setForma] = useState(FORMAS.includes(atual) ? atual : "");
  const [salvando, setSalvando] = useState(false);
  const [error, setError] = useState("");

  async function confirmar() {
    if (!forma) {
      setError("Selecione a forma de pagamento.");
      return;
    }
    setSalvando(true);
    setError("");
    const result = await alterarFormaPagamento(ingresso.id, forma);
    setSalvando(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    router.refresh();
    onClose();
  }

  return (
    <Modal open onClose={onClose} size="md">
      <ModalHeader title={`Forma de pagamento — ${ingresso.numero}`} onClose={onClose} />
      <ModalBody>
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            {ingresso.tipo} · {ingresso.comprador} · {formatCurrency(ingresso.valor)}
            <br />
            Pago hoje como: <strong>{atual || "—"}</strong>
          </p>
          <div>
            <Label required>Nova forma de pagamento</Label>
            <Select value={forma} onChange={(e) => setForma(e.target.value)}>
              <option value="">Selecione...</option>
              {FORMAS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </Select>
          </div>
          <p className="text-[11px] text-gray-400">
            O valor continua o mesmo; só muda a forma em que ele entra no caixa e nos relatórios. Vendas de um caixa já fechado
            precisam que o caixa seja reaberto antes.
          </p>
          {error && (
            <div className="rounded-[4px] border border-danger-600/30 bg-danger-50 px-3 py-2 text-xs text-danger-700">{error}</div>
          )}
        </div>
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={onClose} disabled={salvando}>
          Cancelar
        </Button>
        <Button onClick={confirmar} disabled={salvando || !forma || forma === atual}>
          {salvando ? "Salvando..." : "Salvar"}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
