import BrandLogo from "@/components/BrandLogo";
import { BUTTON_STYLES, COLORS, FONTS, RADII, SHADOWS } from "@/theme/tokens";
import { TERMS_VERSION } from "@/utils/chileBankUtils";
import {
  DEFAULT_COMMISSION_RATE,
  DEFAULT_PAYMENT_MODE,
  PaymentMode,
  getCommissionLabels,
} from "@/utils/pricingUtils";
import { X } from "lucide-react-native";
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
  highlightSection?: "mandate" | "cancellation" | "privacy" | "verification";
  commissionRate?: number;
  paymentMode?: PaymentMode;
}

export default function TermsModal({
  visible,
  onClose,
  highlightSection,
  commissionRate = DEFAULT_COMMISSION_RATE,
  paymentMode = DEFAULT_PAYMENT_MODE,
}: TermsModalProps) {
  const isPilotFree = paymentMode === "pilot_free";
  const effectiveRate = isPilotFree ? 0 : commissionRate;
  const { feeLabel, payoutLabel, splitLabel } =
    getCommissionLabels(effectiveRate);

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
            <View style={styles.headerLeft}>
              <View style={styles.logoBadge}>
                <BrandLogo variant="icon" tone="onDark" size={22} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>Términos, Pagos y Privacidad</Text>
                <Text style={styles.version}>
                  MiBabysitter.cl · Versión {TERMS_VERSION} (Chile)
                </Text>
              </View>
            </View>
            <TouchableOpacity
              style={styles.closeIconBtn}
              onPress={onClose}
              accessibilityLabel="Cerrar términos"
            >
              <X size={18} color={COLORS.textInverse} strokeWidth={2.2} />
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
                {isPilotFree
                  ? "2. Modalidad Piloto Directo (0% Comisión)"
                  : "2. Mandato de Recaudación, Pago Protegido y Liquidación"}
              </Text>

              {isPilotFree ? (
                <>
                  <Text style={styles.paragraph}>
                    Esta reserva opera bajo modalidad{" "}
                    <Text style={styles.bold}>
                      Piloto Directo (0% comisión)
                    </Text>
                    . Durante el piloto, MiBabysitter.cl facilita la conexión,
                    verificación y coordinación sin recaudar ni retener fondos:
                    el pago del servicio se coordina y realiza directamente
                    entre la familia y la niñera.
                  </Text>
                  <Text style={styles.paragraph}>
                    • <Text style={styles.bold}>Honorarios:</Text> La niñera
                    recibe el 100% del monto pactado directamente de la familia
                    y es responsable de emitir su Boleta de Honorarios cuando
                    corresponda.
                  </Text>
                </>
              ) : (
                <>
                  <Text style={styles.paragraph}>
                    Al pagar una reserva bajo modalidad de Pago Protegido, la
                    familia otorga a MiBabysitter.cl mandato expreso para
                    recaudar el 100% del monto acordado por cuenta de terceros,
                    resguardar los fondos hasta el término del turno, descontar
                    la comisión de uso de plataforma (
                    <Text style={styles.bold}>{feeLabel} IVA incluido</Text>,
                    que cubre verificación, tecnología, soporte, Pago Protegido
                    y gestión de pagos) y transferir el saldo líquido (
                    <Text style={styles.bold}>{payoutLabel}</Text>) a la cuenta
                    bancaria informada por la niñera.
                  </Text>
                  <Text style={styles.paragraph}>
                    • <Text style={styles.bold}>Transferencia directa:</Text> En
                    pagos por transferencia bancaria, el sistema puede aplicar
                    un pequeño ajuste único de identificación (entre $1 y $99
                    CLP de descuento para la familia) asumido íntegramente por
                    MiBabysitter.cl, manteniendo intacto el{" "}
                    <Text style={styles.bold}>{payoutLabel}</Text> líquido de la
                    niñera.
                  </Text>
                  <Text style={styles.paragraph}>
                    • <Text style={styles.bold}>Plazo de pago (SLA):</Text> Una
                    vez que la niñera acepta una solicitud, la familia dispone
                    de <Text style={styles.bold}>12 horas</Text> para pagar si
                    el turno comienza en 24 horas o más, o de{" "}
                    <Text style={styles.bold}>2 horas</Text> si comienza dentro
                    de las próximas 24 horas (siempre con un tope máximo de 60
                    minutos antes del inicio). Si no se acredita el pago a
                    tiempo, la reserva expira automáticamente sin cobro.
                  </Text>
                  <Text style={styles.paragraph}>
                    • <Text style={styles.bold}>Liquidación a niñeras:</Text>{" "}
                    Las transferencias se ejecutan dentro de{" "}
                    <Text style={styles.bold}>24 a 48 horas hábiles</Text>{" "}
                    posteriores al cierre del turno. Cada niñera es responsable
                    de sus obligaciones tributarias y de emitir su Boleta de
                    Honorarios a la familia cuando corresponda.
                  </Text>
                  <Text style={styles.paragraph}>
                    •{" "}
                    <Text style={styles.bold}>
                      Vigencia y actualización de comisión:
                    </Text>{" "}
                    Cada reserva congela la tasa vigente al momento de crearse.
                    MiBabysitter.cl podrá actualizar la comisión para nuevas
                    reservas informando previamente a los usuarios en la
                    plataforma.
                  </Text>
                </>
              )}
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
              {isPilotFree ? (
                <>
                  <Text style={styles.paragraph}>
                    • <Text style={styles.bold}>Cancelación con aviso:</Text> Te
                    pedimos avisar a la niñera con al menos{" "}
                    <Text style={styles.bold}>12 horas</Text> de anticipación si
                    necesitas cancelar o reprogramar, respetando su bloqueo de
                    agenda.
                  </Text>
                  <Text style={styles.paragraph}>
                    • <Text style={styles.bold}>Acuerdo directo:</Text> Al no
                    existir cobro intermedio en modo Piloto Directo, cualquier
                    ajuste de horario o compensación se acuerda directamente
                    entre familia y niñera.
                  </Text>
                </>
              ) : (
                <>
                  <Text style={styles.paragraph}>
                    • <Text style={styles.bold}>Antes del pago:</Text>{" "}
                    Cancelación libre y sin costo para ambas partes.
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
                    se aplica una{" "}
                    <Text style={styles.bold}>retención del 50%</Text> del monto
                    reservado para compensar el bloqueo de agenda de la niñera y
                    costos operativos (repartido según la proporción vigente de
                    la reserva: {splitLabel}) y se reembolsa el{" "}
                    <Text style={styles.bold}>50% restante</Text> a la familia.
                  </Text>
                  <Text style={styles.paragraph}>
                    •{" "}
                    <Text style={styles.bold}>
                      Regreso anticipado durante el turno:
                    </Text>{" "}
                    si la familia finaliza antes del horario pactado, se respeta
                    el <Text style={styles.bold}>100% del monto reservado</Text>
                    .
                  </Text>
                  <Text style={styles.paragraph}>
                    •{" "}
                    <Text style={styles.bold}>
                      Cancelación o inasistencia de la niñera:
                    </Text>{" "}
                    <Text style={styles.bold}>reembolso del 100%</Text> a la
                    familia, o reasignación asistida por Soporte si la familia
                    lo prefiere.
                  </Text>
                  <Text style={styles.paragraph}>
                    • <Text style={styles.bold}>Disputas e incidentes:</Text>{" "}
                    cualquier reclamo debe reportarse a Soporte MiBabysitter
                    dentro de las <Text style={styles.bold}>24 horas</Text>{" "}
                    siguientes al término del turno para suspender la
                    liquidación mientras se revisa el caso.
                  </Text>
                </>
              )}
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
                procesados mediante transferencia bancaria directa o pasarelas
                certificadas (Flow.cl / Webpay Plus).
              </Text>
              <Text style={styles.paragraph}>
                • <Text style={styles.bold}>Privacidad de ubicación:</Text>{" "}
                Antes de confirmarse la reserva, la niñera solo visualiza la
                comuna y un radio aproximado. La dirección exacta y el teléfono
                se revelan únicamente en turnos confirmados{" "}
                {isPilotFree
                  ? "y aceptados por la niñera"
                  : "con Pago Protegido"}{" "}
                y se archivan al finalizar el servicio.
              </Text>
              <Text style={styles.paragraph}>
                •{" "}
                <Text style={styles.bold}>
                  Foto de perfil privada (Ley 21.719 y Ley 21.430):
                </Text>{" "}
                La foto de rostro de cada niñera se almacena en repositorio
                privado sin metadatos de ubicación (EXIF/GPS) y se utiliza
                exclusivamente para verificación interna y reconocimiento
                presencial durante turnos confirmados (sin reconocimiento facial
                ni biometría). Nunca aparece en búsquedas públicas ni
                buscadores, vuelve a iniciales al finalizar el turno y queda
                prohibida su descarga o difusión a terceros. Al subirla, la
                niñera declara que aparece únicamente ella, sin niños ni
                terceras personas.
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

            <View
              style={[
                styles.section,
                highlightSection === "verification" && styles.sectionHighlight,
              ]}
            >
              <Text style={styles.sectionTitle}>
                5. Verificación de Perfiles y Alcance (Ley 19.496 y 21.719)
              </Text>
              <Text style={styles.paragraph}>
                • <Text style={styles.bold}>Diligencia razonable:</Text> Antes
                de activar un perfil con el sello{" "}
                <Text style={styles.bold}>Perfil Verificado</Text>, nuestro
                equipo realiza una revisión manual que contempla confirmación de
                identidad y foto de perfil, entrevista o contacto directo,
                revisión de calidad de perfil y consulta en el Registro Nacional
                de Inhabilidades para trabajar con menores de edad del Servicio
                de Registro Civil e Identificación de Chile.
              </Text>
              <Text style={styles.paragraph}>
                • <Text style={styles.bold}>Minimización de datos:</Text> En
                cumplimiento de la Ley 21.719, MiBabysitter.cl no almacena
                copias de cédulas de identidad ni certificados PDF; únicamente
                registra el estado de verificación y la fecha de consulta para
                control operativo.
              </Text>
              <Text style={styles.paragraph}>
                • <Text style={styles.bold}>Alcance de la verificación:</Text>{" "}
                Los controles reflejan la información disponible al momento de
                la activación del perfil y no constituyen vínculo laboral ni
                garantía absoluta sobre conductas futuras. La decisión final de
                contratación y coordinación recae siempre en la familia.
              </Text>
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity
              style={BUTTON_STYLES.primary}
              onPress={onClose}
              activeOpacity={0.85}
            >
              <Text style={BUTTON_STYLES.primaryText}>Entendido</Text>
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
    backgroundColor: COLORS.overlay,
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  card: {
    width: "100%",
    maxWidth: 520,
    maxHeight: "86%",
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.lg,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    ...SHADOWS.modal,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: COLORS.brandIndigoDark,
    paddingHorizontal: 18,
    paddingVertical: 15,
    gap: 12,
  },
  headerLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  logoBadge: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: "rgba(255,255,255,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontFamily: FONTS.bold,
    fontSize: 17,
    color: COLORS.textInverse,
    letterSpacing: -0.2,
  },
  version: {
    fontFamily: FONTS.medium,
    fontSize: 12,
    color: "#CFD5EB",
    marginTop: 2,
  },
  closeIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  scroll: {
    backgroundColor: COLORS.bgCanvas,
  },
  scrollContent: {
    padding: 16,
    gap: 12,
  },
  section: {
    backgroundColor: COLORS.bgSurface,
    borderRadius: RADII.md,
    padding: 15,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  sectionHighlight: {
    borderColor: COLORS.brandPeach,
    borderWidth: 1.5,
    backgroundColor: COLORS.brandPeachSoft,
  },
  sectionTitle: {
    fontFamily: FONTS.bold,
    fontSize: 14.5,
    color: COLORS.brandIndigo,
    marginBottom: 8,
  },
  paragraph: {
    fontFamily: FONTS.regular,
    fontSize: 13.5,
    color: COLORS.textSecondary,
    lineHeight: 20,
    marginBottom: 6,
  },
  bold: {
    fontFamily: FONTS.bold,
    color: COLORS.textPrimary,
  },
  footer: {
    padding: 14,
    backgroundColor: COLORS.bgSurface,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderSubtle,
  },
});
