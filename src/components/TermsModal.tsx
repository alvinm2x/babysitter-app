import { TERMS_VERSION } from "@/utils/chileBankUtils";
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

interface TermsModalProps {
  visible: boolean;
  onClose: () => void;
  highlightSection?: "mandate" | "cancellation" | "privacy";
}

export default function TermsModal({
  visible,
  onClose,
  highlightSection,
}: TermsModalProps) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={styles.title}>Términos, Pagos y Privacidad</Text>
              <Text style={styles.version}>
                MiBabysitter.cl · Versión {TERMS_VERSION} (Chile)
              </Text>
            </View>
            <TouchableOpacity style={styles.closeIconBtn} onPress={onClose}>
              <Text style={styles.closeIconText}>×</Text>
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={true}
          >
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>
                1. Intermediación Tecnológica (Sin Vínculo Laboral)
              </Text>
              <Text style={styles.paragraph}>
                MiBabysitter.cl actúa exclusivamente como plataforma tecnológica
                de intermediación (Marketplace) que conecta a familias con
                niñeras independientes en Chile. MiBabysitter.cl no es empleador
                ni agencia de servicios transitorios: cada niñera fija su propia
                tarifa por hora, define sus comunas, días y bloques de
                disponibilidad, y decide libremente aceptar o rechazar cada
                solicitud sin subordinación ni dependencia.
              </Text>
            </View>

            <View
              style={[
                styles.section,
                highlightSection === "mandate" && styles.sectionHighlight,
              ]}
            >
              <Text style={styles.sectionTitle}>
                2. Mandato de Recaudación, Custodia (Escrow) y Liquidación
              </Text>
              <Text style={styles.paragraph}>
                Al pagar una reserva, la familia otorga a MiBabysitter.cl
                mandato expreso para recaudar el 100% del monto acordado por
                cuenta de terceros, custodiar los fondos hasta el término del
                turno, descontar la comisión de uso de plataforma (30%, que
                cubre tecnología, soporte, custodia y procesamiento de pagos) y
                transferir el saldo líquido (70%) a la cuenta bancaria informada
                por la niñera.
              </Text>
              <Text style={styles.paragraph}>
                • <Text style={styles.bold}>Plazo de pago (SLA):</Text> Una vez
                que la niñera acepta una solicitud, la familia dispone de{" "}
                <Text style={styles.bold}>12 horas</Text> para pagar si el turno
                comienza en 24 horas o más, o de{" "}
                <Text style={styles.bold}>2 horas</Text> si comienza dentro de
                las próximas 24 horas (siempre con un tope máximo de 60 minutos
                antes del inicio). Si no se paga a tiempo, la reserva expira
                automáticamente sin cobro.
              </Text>
              <Text style={styles.paragraph}>
                • <Text style={styles.bold}>Liquidación a niñeras:</Text> Las
                transferencias se ejecutan dentro de{" "}
                <Text style={styles.bold}>24 a 48 horas hábiles</Text>{" "}
                posteriores al cierre del turno. Cada niñera es responsable de
                sus obligaciones tributarias y de emitir su Boleta de Honorarios
                a la familia cuando corresponda.
              </Text>
            </View>

            <View
              style={[
                styles.section,
                highlightSection === "cancellation" && styles.sectionHighlight,
              ]}
            >
              <Text style={styles.sectionTitle}>
                3. Política de Cancelación, Regreso Anticipado y Disputas
              </Text>
              <Text style={styles.paragraph}>
                • <Text style={styles.bold}>Antes del pago:</Text> Cancelación
                libre y sin costo para ambas partes.
              </Text>
              <Text style={styles.paragraph}>
                •{" "}
                <Text style={styles.bold}>
                  Familia cancela con 12 horas o más de anticipación
                </Text>{" "}
                (o dentro de los primeros 15 minutos tras pagar, siempre que
                falten más de 2 horas para el inicio):{" "}
                <Text style={styles.bold}>reembolso del 100%</Text>.
              </Text>
              <Text style={styles.paragraph}>
                •{" "}
                <Text style={styles.bold}>
                  Familia cancela con menos de 12 horas de anticipación:
                </Text>{" "}
                se aplica una <Text style={styles.bold}>retención del 50%</Text>{" "}
                del monto reservado para compensar el bloqueo de agenda de la
                niñera y costos operativos (repartido 70/30) y se reembolsa el{" "}
                <Text style={styles.bold}>50% restante</Text> a la familia.
              </Text>
              <Text style={styles.paragraph}>
                •{" "}
                <Text style={styles.bold}>
                  Regreso anticipado durante el turno:
                </Text>{" "}
                si la familia finaliza antes del horario pactado, se respeta el{" "}
                <Text style={styles.bold}>100% del monto reservado</Text>.
              </Text>
              <Text style={styles.paragraph}>
                •{" "}
                <Text style={styles.bold}>
                  Cancelación o inasistencia de la niñera:
                </Text>{" "}
                <Text style={styles.bold}>reembolso del 100%</Text> a la
                familia, o reasignación asistida por Soporte si la familia lo
                prefiere.
              </Text>
              <Text style={styles.paragraph}>
                • <Text style={styles.bold}>Disputas e incidentes:</Text>{" "}
                cualquier reclamo debe reportarse a Soporte MiBabysitter dentro
                de las <Text style={styles.bold}>24 horas</Text> siguientes al
                término del turno para suspender la liquidación mientras se
                revisa el caso.
              </Text>
            </View>

            <View
              style={[
                styles.section,
                highlightSection === "privacy" && styles.sectionHighlight,
              ]}
            >
              <Text style={styles.sectionTitle}>
                4. Seguridad de Pagos (PCI-DSS) y Protección de Datos (Ley
                21.719)
              </Text>
              <Text style={styles.paragraph}>
                • <Text style={styles.bold}>Tarjetas y bancos:</Text>{" "}
                MiBabysitter.cl nunca captura, procesa ni almacena números de
                tarjetas ni claves bancarias. Los pagos electrónicos son
                procesados íntegramente por pasarelas certificadas (Flow.cl /
                Webpay Plus).
              </Text>
              <Text style={styles.paragraph}>
                • <Text style={styles.bold}>Privacidad de ubicación:</Text>{" "}
                Antes de confirmarse el pago, la niñera solo visualiza la comuna
                y un radio aproximado. La dirección exacta y el teléfono se
                revelan únicamente en turnos confirmados con pago en custodia y
                se archivan al finalizar el servicio.
              </Text>
              <Text style={styles.paragraph}>
                •{" "}
                <Text style={styles.bold}>
                  Datos bancarios y RUT de niñeras:
                </Text>{" "}
                Se almacenan en tabla privada de acceso restringido con el fin
                exclusivo de transferir ganancias líquidas y emitir respaldos
                contables. Puedes actualizarlos o solicitar su eliminación una
                vez liquidadas todas tus transferencias pendientes.
              </Text>
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity style={styles.acceptBtn} onPress={onClose}>
              <Text style={styles.acceptBtnText}>Entendido</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  card: {
    width: "100%",
    maxWidth: 520,
    maxHeight: "86%",
    backgroundColor: "#ffffff",
    borderRadius: 16,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#1A365D",
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  title: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#ffffff",
  },
  version: {
    fontSize: 12,
    color: "#CBD5E0",
    marginTop: 2,
  },
  closeIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  closeIconText: {
    color: "#ffffff",
    fontSize: 22,
    lineHeight: 24,
    fontWeight: "bold",
  },
  scroll: {
    backgroundColor: "#F7FAF6",
  },
  scrollContent: {
    padding: 18,
    gap: 14,
  },
  section: {
    backgroundColor: "#ffffff",
    borderRadius: 10,
    padding: 14,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  sectionHighlight: {
    borderColor: "#D69E2E",
    borderWidth: 1.5,
    backgroundColor: "#FFFAF0",
  },
  sectionTitle: {
    fontSize: 14.5,
    fontWeight: "bold",
    color: "#1A365D",
    marginBottom: 8,
  },
  paragraph: {
    fontSize: 13,
    color: "#4A5568",
    lineHeight: 19,
    marginBottom: 6,
  },
  bold: {
    fontWeight: "bold",
    color: "#1A202C",
  },
  footer: {
    padding: 14,
    backgroundColor: "#ffffff",
    borderTopWidth: 1,
    borderTopColor: "#e2e8f0",
  },
  acceptBtn: {
    backgroundColor: "#3182CE",
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
  },
  acceptBtnText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "bold",
  },
});
