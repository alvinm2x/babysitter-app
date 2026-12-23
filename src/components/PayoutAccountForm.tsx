import AdaptiveChipGrid from "@/components/AdaptiveChipGrid";
import TermsModal from "@/components/TermsModal";
import { BUTTON_STYLES, COLORS, FONTS, RADII } from "@/theme/tokens";
import {
  CHILEAN_ACCOUNT_TYPES,
  CHILEAN_BANKS,
  ChileanAccountType,
  PayoutAccountData,
  extractCuentaRutNumber,
  formatRut,
  isValidChileanRut,
  maskAccountNumber,
} from "@/utils/chileBankUtils";
import { supabase } from "@/utils/supabase";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  FileText,
  Info,
  Landmark,
  Lock,
  Sparkles,
} from "lucide-react-native";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

interface PayoutAccountFormProps {
  babysitterId: string;
  defaultHolderName?: string;
  defaultEmail?: string;
  initialAccount?: PayoutAccountData | null;
  startInEditMode?: boolean;
  onSaved?: (account: PayoutAccountData) => void;
  onCancel?: () => void;
}

const showAlert = (title: string, message: string) => {
  if (Platform.OS === "web") {
    alert(`${title}: ${message}`);
  } else {
    Alert.alert(title, message);
  }
};

export default function PayoutAccountForm({
  babysitterId,
  defaultHolderName = "",
  defaultEmail = "",
  initialAccount = null,
  startInEditMode = false,
  onSaved,
  onCancel,
}: PayoutAccountFormProps) {
  const [isEditing, setIsEditing] = useState<boolean>(
    startInEditMode || !initialAccount,
  );
  const [saving, setSaving] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [showPrivacyTerms, setShowPrivacyTerms] = useState(false);

  const [holderName, setHolderName] = useState(
    initialAccount?.account_holder_name || defaultHolderName,
  );
  const [rut, setRut] = useState(
    initialAccount?.rut ? formatRut(initialAccount.rut) : "",
  );
  const [selectedBank, setSelectedBank] = useState<string>(() => {
    if (!initialAccount?.bank_name) return "BancoEstado";
    const isKnown = (CHILEAN_BANKS as readonly string[]).includes(
      initialAccount.bank_name,
    );
    return isKnown ? initialAccount.bank_name : "Otro";
  });
  const [customBankName, setCustomBankName] = useState<string>(() => {
    if (!initialAccount?.bank_name) return "";
    const isKnown = (CHILEAN_BANKS as readonly string[]).includes(
      initialAccount.bank_name,
    );
    return isKnown ? "" : initialAccount.bank_name;
  });
  const [accountType, setAccountType] = useState<ChileanAccountType>(
    initialAccount?.account_type || "CuentaRUT",
  );
  const [accountNumber, setAccountNumber] = useState(
    initialAccount?.account_number || "",
  );
  const [payoutEmail, setPayoutEmail] = useState(
    initialAccount?.payout_email || defaultEmail,
  );
  const [isThirdPartyHolder, setIsThirdPartyHolder] = useState<boolean>(
    Boolean(initialAccount?.is_third_party_holder),
  );

  useEffect(() => {
    if (initialAccount) {
      setHolderName(initialAccount.account_holder_name || defaultHolderName);
      setRut(initialAccount.rut ? formatRut(initialAccount.rut) : "");
      const isKnown = (CHILEAN_BANKS as readonly string[]).includes(
        initialAccount.bank_name,
      );
      setSelectedBank(isKnown ? initialAccount.bank_name : "Otro");
      setCustomBankName(isKnown ? "" : initialAccount.bank_name);
      setAccountType(initialAccount.account_type || "CuentaRUT");
      setAccountNumber(initialAccount.account_number || "");
      setPayoutEmail(initialAccount.payout_email || defaultEmail);
      setIsThirdPartyHolder(Boolean(initialAccount.is_third_party_holder));
      if (!startInEditMode) setIsEditing(false);
    } else {
      if (!holderName && defaultHolderName) setHolderName(defaultHolderName);
      if (!payoutEmail && defaultEmail) setPayoutEmail(defaultEmail);
    }
  }, [initialAccount, defaultHolderName, defaultEmail, startInEditMode]);

  const rutValid = isValidChileanRut(rut);
  const rutHasInput = rut.trim().length > 0;
  const suggestedCuentaRut = rutValid ? extractCuentaRutNumber(rut) : "";
  const isBancoEstadoCuentaRut =
    selectedBank === "BancoEstado" && accountType === "CuentaRUT";

  const handleSelectBank = (bank: string) => {
    setSelectedBank(bank);
    if (bank === "BancoEstado" && accountType === "CuentaRUT") {
      if (!accountNumber.trim() && suggestedCuentaRut) {
        setAccountNumber(suggestedCuentaRut);
      }
    } else if (bank !== "BancoEstado" && accountType === "CuentaRUT") {
      setAccountType("Cuenta Vista");
    }
  };

  const handleSelectAccountType = (type: string) => {
    const typed = type as ChileanAccountType;
    setAccountType(typed);
    if (typed === "CuentaRUT") {
      setSelectedBank("BancoEstado");
      if (suggestedCuentaRut) {
        setAccountNumber(suggestedCuentaRut);
      }
    }
  };

  const handleRutChange = (val: string) => {
    const formatted = formatRut(val);
    setRut(formatted);
    if (
      selectedBank === "BancoEstado" &&
      accountType === "CuentaRUT" &&
      isValidChileanRut(formatted)
    ) {
      const body = extractCuentaRutNumber(formatted);
      if (!accountNumber.trim() || accountNumber === suggestedCuentaRut) {
        setAccountNumber(body);
      }
    }
  };

  const handleSave = async () => {
    if (!babysitterId) {
      showAlert("Sesión requerida", "Vuelve a iniciar sesión para guardar.");
      return;
    }

    const cleanHolder = holderName.trim();
    if (cleanHolder.length < 3) {
      showAlert(
        "Titular requerido",
        "Ingresa el nombre completo del titular de la cuenta bancaria.",
      );
      return;
    }

    if (!isValidChileanRut(rut)) {
      showAlert(
        "RUT inválido",
        "Revisa el RUT y su dígito verificador (ej: 12.345.678-9).",
      );
      return;
    }

    const finalBankName =
      selectedBank === "Otro" ? customBankName.trim() : selectedBank;
    if (finalBankName.length < 2) {
      showAlert("Banco requerido", "Indica el nombre de tu banco o prepago.");
      return;
    }

    const cleanAccountNumber = accountNumber.replace(/\D/g, "");
    if (cleanAccountNumber.length < 4) {
      showAlert(
        "Número de cuenta inválido",
        "Ingresa un número de cuenta válido (solo números, mínimo 4 dígitos).",
      );
      return;
    }

    const cleanEmail = payoutEmail.trim().toLowerCase();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      showAlert(
        "Correo inválido",
        "Ingresa un correo válido para el comprobante o déjalo vacío.",
      );
      return;
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const payload: PayoutAccountData = {
        babysitter_id: babysitterId,
        account_holder_name: cleanHolder,
        rut: formatRut(rut),
        bank_name: finalBankName,
        account_type: accountType,
        account_number: cleanAccountNumber,
        payout_email: cleanEmail || null,
        is_third_party_holder: isThirdPartyHolder,
        privacy_consent_at: nowIso,
      };

      const { data, error } = await supabase
        .from("babysitter_payout_accounts")
        .upsert(payload, { onConflict: "babysitter_id" })
        .select("*")
        .single();

      if (error) throw error;

      const saved = (data as PayoutAccountData) || payload;
      setSavedFeedback(true);
      setTimeout(() => {
        setSavedFeedback(false);
        setIsEditing(false);
        onSaved?.(saved);
      }, 900);
    } catch (err: any) {
      showAlert(
        "Error al guardar datos bancarios",
        err?.message || "Intenta nuevamente.",
      );
    } finally {
      setSaving(false);
    }
  };

  if (!isEditing && initialAccount) {
    return (
      <View style={styles.summaryCard}>
        <View style={styles.summaryHeader}>
          <View style={styles.verifiedBadge}>
            <CheckCircle2
              size={13}
              color={COLORS.statusSuccess}
              strokeWidth={2.2}
            />
            <Text style={styles.verifiedBadgeText}>
              Cuenta lista para pagos
            </Text>
          </View>
          <TouchableOpacity
            style={styles.editBtn}
            onPress={() => setIsEditing(true)}
            activeOpacity={0.8}
          >
            <Edit3 size={13} color={COLORS.brandIndigo} strokeWidth={2} />
            <Text style={styles.editBtnText}>Editar</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.summaryMainRow}>
          <Landmark size={15} color={COLORS.brandIndigo} strokeWidth={2} />
          <Text style={styles.summaryMain}>
            {initialAccount.bank_name} · {initialAccount.account_type}
          </Text>
        </View>

        <Text style={styles.summarySubTabular}>
          Cuenta: {maskAccountNumber(initialAccount.account_number)} · RUT:{" "}
          {formatRut(initialAccount.rut)}
        </Text>
        <Text style={styles.summarySub}>
          Titular: {initialAccount.account_holder_name}
          {initialAccount.is_third_party_holder ? " (Titular tercero)" : ""}
        </Text>
        {initialAccount.payout_email ? (
          <Text style={styles.summarySub}>
            Comprobante a: {initialAccount.payout_email}
          </Text>
        ) : null}

        <View style={styles.slaNoteRow}>
          <Clock size={13} color={COLORS.brandSageDark} strokeWidth={2} />
          <Text style={styles.slaNote}>
            Las liquidaciones se transfieren en 24 a 48 horas hábiles tras
            finalizar cada turno.
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.formContainer}>
      <View style={styles.privacyBanner}>
        <View style={styles.bannerHeaderRow}>
          <Lock size={14} color={COLORS.brandPeachDark} strokeWidth={2} />
          <Text style={styles.privacyBannerTitle}>
            Información estrictamente confidencial
          </Text>
        </View>
        <Text style={styles.privacyBannerText}>
          Estos datos nunca son visibles para las familias. Se resguardan en
          acceso privado únicamente para transferirte tus ganancias (70% líquido
          en 24–48h hábiles post-turno).
        </Text>
      </View>

      <Text style={styles.label}>Nombre completo del titular *</Text>
      <TextInput
        style={styles.input}
        placeholder="Ej: Camila Andrea Pérez Soto"
        placeholderTextColor={COLORS.textMuted}
        value={holderName}
        onChangeText={setHolderName}
      />

      <View style={styles.rutLabelRow}>
        <Text style={styles.label}>RUT del titular *</Text>
        {rutHasInput && (
          <View style={styles.rutStatusBadge}>
            {rutValid ? (
              <CheckCircle2
                size={13}
                color={COLORS.statusSuccess}
                strokeWidth={2.2}
              />
            ) : (
              <AlertCircle
                size={13}
                color={COLORS.statusDanger}
                strokeWidth={2.2}
              />
            )}
            <Text
              style={[
                styles.rutStatusText,
                rutValid ? styles.rutValid : styles.rutInvalid,
              ]}
            >
              {rutValid ? "RUT válido" : "Revisa el dígito verificador"}
            </Text>
          </View>
        )}
      </View>
      <TextInput
        style={[
          styles.input,
          styles.tabularInput,
          rutHasInput && !rutValid && styles.inputError,
          rutValid && styles.inputSuccess,
        ]}
        placeholder="12.345.678-9"
        placeholderTextColor={COLORS.textMuted}
        value={rut}
        onChangeText={handleRutChange}
        autoCapitalize="characters"
        maxLength={12}
      />

      <Text style={styles.label}>Banco o prepago *</Text>
      <View style={{ marginBottom: 14 }}>
        <AdaptiveChipGrid
          options={[...CHILEAN_BANKS]}
          mode="single"
          selected={selectedBank}
          onSelect={handleSelectBank}
          shape="pill"
          compact
          maxVisible={6}
          expandLabel="Más bancos"
          collapseLabel="Ver menos"
        />
      </View>

      {selectedBank === "Otro" && (
        <>
          <Text style={styles.label}>Nombre del banco *</Text>
          <TextInput
            style={styles.input}
            placeholder="Ej: Coopeuch, Banco Ripley..."
            placeholderTextColor={COLORS.textMuted}
            value={customBankName}
            onChangeText={setCustomBankName}
          />
        </>
      )}

      <Text style={styles.label}>Tipo de cuenta *</Text>
      <View style={{ marginBottom: 14 }}>
        <AdaptiveChipGrid
          options={[...CHILEAN_ACCOUNT_TYPES]}
          mode="single"
          selected={accountType}
          onSelect={handleSelectAccountType}
          shape="rounded"
          compact
        />
      </View>

      <View style={styles.rutLabelRow}>
        <Text style={styles.label}>Número de cuenta (solo números) *</Text>
        {isBancoEstadoCuentaRut &&
          suggestedCuentaRut &&
          accountNumber !== suggestedCuentaRut && (
            <TouchableOpacity
              style={styles.shortcutBtn}
              onPress={() => setAccountNumber(suggestedCuentaRut)}
            >
              <Sparkles size={12} color={COLORS.brandIndigo} strokeWidth={2} />
              <Text style={styles.cuentaRutShortcut}>
                Usar mi RUT ({suggestedCuentaRut})
              </Text>
            </TouchableOpacity>
          )}
      </View>
      <TextInput
        style={[styles.input, styles.tabularInput]}
        placeholder={
          isBancoEstadoCuentaRut
            ? "Tu RUT sin puntos ni dígito verificador"
            : "Ej: 00123456789"
        }
        placeholderTextColor={COLORS.textMuted}
        value={accountNumber}
        onChangeText={(txt) => setAccountNumber(txt.replace(/\D/g, ""))}
        keyboardType="number-pad"
      />
      {isBancoEstadoCuentaRut && (
        <View style={styles.helperRow}>
          <Info size={13} color={COLORS.textMuted} strokeWidth={2} />
          <Text style={styles.helperHint}>
            En CuentaRUT el número de cuenta es tu RUT sin puntos, guion ni
            dígito verificador.
          </Text>
        </View>
      )}

      <Text style={styles.label}>
        Correo para recibir comprobante (Opcional)
      </Text>
      <TextInput
        style={styles.input}
        placeholder="tu@correo.com"
        placeholderTextColor={COLORS.textMuted}
        value={payoutEmail}
        onChangeText={setPayoutEmail}
        autoCapitalize="none"
        keyboardType="email-address"
      />

      <TouchableOpacity
        style={styles.checkboxRow}
        activeOpacity={0.8}
        onPress={() => setIsThirdPartyHolder(!isThirdPartyHolder)}
      >
        <View
          style={[
            styles.checkboxBox,
            isThirdPartyHolder && styles.checkboxBoxChecked,
          ]}
        >
          {isThirdPartyHolder && (
            <Check size={13} color={COLORS.textInverse} strokeWidth={3} />
          )}
        </View>
        <Text style={styles.checkboxLabel}>
          Esta cuenta pertenece a un tercero (ej. familiar) y autorizo
          expresamente a MiBabysitter.cl a transferir mis ganancias a este
          titular.
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.privacyLinkBtn}
        onPress={() => setShowPrivacyTerms(true)}
      >
        <FileText size={14} color={COLORS.brandIndigo} strokeWidth={1.9} />
        <Text style={styles.privacyLinkText}>
          Ver Política de Pagos y Protección de Datos (Ley 21.719)
        </Text>
      </TouchableOpacity>

      <View style={styles.actionsRow}>
        {(initialAccount || onCancel) && (
          <TouchableOpacity
            style={BUTTON_STYLES.secondary}
            onPress={() => {
              if (initialAccount) setIsEditing(false);
              onCancel?.();
            }}
            disabled={saving}
            activeOpacity={0.8}
          >
            <Text style={BUTTON_STYLES.secondaryText}>Cancelar</Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity
          style={[
            BUTTON_STYLES.primary,
            { flex: 1 },
            savedFeedback && styles.saveBtnSuccess,
          ]}
          onPress={handleSave}
          disabled={saving || savedFeedback}
          activeOpacity={0.85}
        >
          {saving ? (
            <ActivityIndicator color={COLORS.textInverse} size="small" />
          ) : savedFeedback ? (
            <View style={styles.btnContentRow}>
              <Check size={16} color={COLORS.textInverse} strokeWidth={2.5} />
              <Text style={BUTTON_STYLES.primaryText}>Cuenta guardada</Text>
            </View>
          ) : (
            <Text style={BUTTON_STYLES.primaryText}>
              Guardar datos bancarios
            </Text>
          )}
        </TouchableOpacity>
      </View>

      <TermsModal
        visible={showPrivacyTerms}
        onClose={() => setShowPrivacyTerms(false)}
        highlightSection="privacy"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  summaryCard: {
    width: "100%",
    backgroundColor: COLORS.brandSageSoft,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    borderRadius: RADII.md,
    padding: 15,
    marginBottom: 8,
  },
  summaryHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
    gap: 8,
  },
  verifiedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.brandSageBorder,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.pill,
  },
  verifiedBadgeText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.statusSuccess,
  },
  editBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADII.sm,
  },
  editBtnText: {
    fontFamily: FONTS.bold,
    fontSize: 12.5,
    color: COLORS.brandIndigo,
  },
  summaryMainRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginBottom: 5,
  },
  summaryMain: {
    fontFamily: FONTS.bold,
    fontSize: 15,
    color: COLORS.textPrimary,
  },
  summarySubTabular: {
    fontFamily: FONTS.medium,
    fontVariant: ["tabular-nums"],
    fontSize: 13,
    color: COLORS.textPrimary,
    marginBottom: 2,
  },
  summarySub: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: COLORS.textSecondary,
    marginBottom: 2,
  },
  slaNoteRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    marginTop: 8,
  },
  slaNote: {
    flex: 1,
    fontFamily: FONTS.medium,
    fontSize: 12,
    color: COLORS.brandSageDark,
    lineHeight: 17,
  },

  formContainer: {
    width: "100%",
  },
  bannerHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 4,
  },
  privacyBanner: {
    backgroundColor: COLORS.brandPeachSoft,
    borderWidth: 1,
    borderColor: COLORS.brandPeachBorder,
    borderRadius: RADII.md,
    padding: 13,
    marginBottom: 15,
  },
  privacyBannerTitle: {
    fontFamily: FONTS.bold,
    fontSize: 13,
    color: COLORS.brandPeachDark,
  },
  privacyBannerText: {
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    lineHeight: 17,
  },
  label: {
    fontFamily: FONTS.semiBold,
    fontSize: 13.5,
    color: COLORS.textPrimary,
    marginBottom: 6,
  },
  rutLabelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  rutStatusBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 6,
  },
  rutStatusText: {
    fontFamily: FONTS.bold,
    fontSize: 12,
  },
  rutValid: {
    color: COLORS.statusSuccess,
  },
  rutInvalid: {
    color: COLORS.statusDanger,
  },
  shortcutBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 6,
  },
  cuentaRutShortcut: {
    fontFamily: FONTS.bold,
    fontSize: 12,
    color: COLORS.brandIndigo,
    textDecorationLine: "underline",
  },
  input: {
    fontFamily: FONTS.regular,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14.5,
    backgroundColor: COLORS.bgCanvas,
    color: COLORS.textPrimary,
    marginBottom: 14,
  },
  tabularInput: {
    fontVariant: ["tabular-nums"],
  },
  inputError: {
    borderColor: COLORS.statusDanger,
    backgroundColor: COLORS.statusDangerSoft,
  },
  inputSuccess: {
    borderColor: COLORS.brandSage,
  },
  helperRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    marginTop: -9,
    marginBottom: 14,
  },
  helperHint: {
    flex: 1,
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.textSecondary,
    lineHeight: 17,
  },
  checkboxRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: COLORS.bgCanvas,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
    borderRadius: RADII.md,
    padding: 11,
    marginBottom: 12,
  },
  checkboxBox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: COLORS.brandIndigo,
    backgroundColor: COLORS.bgSurface,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  checkboxBoxChecked: {
    backgroundColor: COLORS.brandIndigo,
    borderColor: COLORS.brandIndigo,
  },
  checkboxLabel: {
    flex: 1,
    fontFamily: FONTS.regular,
    fontSize: 12.5,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
  privacyLinkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 15,
    alignSelf: "flex-start",
  },
  privacyLinkText: {
    fontFamily: FONTS.semiBold,
    fontSize: 12.5,
    color: COLORS.brandIndigo,
    textDecorationLine: "underline",
  },
  actionsRow: {
    flexDirection: "row",
    gap: 10,
  },
  btnContentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  saveBtnSuccess: {
    backgroundColor: COLORS.brandSage,
  },
});
