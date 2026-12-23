import AdaptiveChipGrid from "@/components/AdaptiveChipGrid";
import TermsModal from "@/components/TermsModal";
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
            <Text style={styles.verifiedBadgeText}>
              ✅ Cuenta lista para pagos
            </Text>
          </View>
          <TouchableOpacity
            style={styles.editBtn}
            onPress={() => setIsEditing(true)}
          >
            <Text style={styles.editBtnText}>✏️ Editar</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.summaryMain}>
          🏦 {initialAccount.bank_name} · {initialAccount.account_type}
        </Text>
        <Text style={styles.summarySub}>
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

        <Text style={styles.slaNote}>
          ⏱️ Las liquidaciones se transfieren en 24 a 48 horas hábiles tras
          finalizar cada turno.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.formContainer}>
      <View style={styles.privacyBanner}>
        <Text style={styles.privacyBannerTitle}>
          🔒 Información estrictamente confidencial
        </Text>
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
        value={holderName}
        onChangeText={setHolderName}
      />

      <View style={styles.rutLabelRow}>
        <Text style={styles.label}>RUT del titular *</Text>
        {rutHasInput && (
          <Text
            style={[
              styles.rutStatusText,
              rutValid ? styles.rutValid : styles.rutInvalid,
            ]}
          >
            {rutValid ? "✅ RUT válido" : "⚠️ Revisa el DV"}
          </Text>
        )}
      </View>
      <TextInput
        style={[
          styles.input,
          rutHasInput && !rutValid && styles.inputError,
          rutValid && styles.inputSuccess,
        ]}
        placeholder="12.345.678-9"
        value={rut}
        onChangeText={handleRutChange}
        autoCapitalize="characters"
        maxLength={12}
      />

      <Text style={styles.label}>Banco o Prepago *</Text>
      <View style={{ marginBottom: 12 }}>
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
            placeholder="Ej: Coopeuch, Copeuch, Banco Ripley..."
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
              onPress={() => setAccountNumber(suggestedCuentaRut)}
            >
              <Text style={styles.cuentaRutShortcut}>
                ✨ Usar mi RUT ({suggestedCuentaRut})
              </Text>
            </TouchableOpacity>
          )}
      </View>
      <TextInput
        style={styles.input}
        placeholder={
          isBancoEstadoCuentaRut
            ? "Tu RUT sin puntos ni dígito verificador"
            : "Ej: 00123456789"
        }
        value={accountNumber}
        onChangeText={(txt) => setAccountNumber(txt.replace(/\D/g, ""))}
        keyboardType="number-pad"
      />
      {isBancoEstadoCuentaRut && (
        <Text style={styles.helperHint}>
          💡 En CuentaRUT el número de cuenta es tu RUT sin puntos ni guion ni
          dígito verificador.
        </Text>
      )}

      <Text style={styles.label}>
        Correo para recibir comprobante (Opcional)
      </Text>
      <TextInput
        style={styles.input}
        placeholder="tu@correo.com"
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
          {isThirdPartyHolder && <Text style={styles.checkboxTick}>✓</Text>}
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
        <Text style={styles.privacyLinkText}>
          📄 Ver Política de Pagos y Protección de Datos (Ley 21.719)
        </Text>
      </TouchableOpacity>

      <View style={styles.actionsRow}>
        {(initialAccount || onCancel) && (
          <TouchableOpacity
            style={styles.cancelBtn}
            onPress={() => {
              if (initialAccount) setIsEditing(false);
              onCancel?.();
            }}
            disabled={saving}
          >
            <Text style={styles.cancelBtnText}>Cancelar</Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity
          style={[styles.saveBtn, savedFeedback && styles.saveBtnSuccess]}
          onPress={handleSave}
          disabled={saving || savedFeedback}
        >
          {saving ? (
            <ActivityIndicator color="#ffffff" size="small" />
          ) : savedFeedback ? (
            <Text style={styles.saveBtnText}>¡Cuenta Guardada! ✅</Text>
          ) : (
            <Text style={styles.saveBtnText}>Guardar Datos Bancarios</Text>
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
    backgroundColor: "#F0FFF4",
    borderWidth: 1,
    borderColor: "#9AE6B4",
    borderRadius: 12,
    padding: 14,
    marginBottom: 8,
  },
  summaryHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
    gap: 8,
  },
  verifiedBadge: {
    backgroundColor: "#C6F6D5",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  verifiedBadgeText: {
    fontSize: 12,
    fontWeight: "bold",
    color: "#22543D",
  },
  editBtn: {
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#CBD5E0",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  editBtnText: {
    fontSize: 12.5,
    fontWeight: "bold",
    color: "#2B6CB0",
  },
  summaryMain: {
    fontSize: 15,
    fontWeight: "bold",
    color: "#1A202C",
    marginBottom: 4,
  },
  summarySub: {
    fontSize: 13,
    color: "#2D3748",
    marginBottom: 2,
  },
  slaNote: {
    fontSize: 12,
    color: "#2F855A",
    marginTop: 8,
    lineHeight: 17,
  },
  formContainer: {
    width: "100%",
  },
  privacyBanner: {
    backgroundColor: "#EBF8FF",
    borderWidth: 1,
    borderColor: "#BEE3F8",
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
  },
  privacyBannerTitle: {
    fontSize: 13,
    fontWeight: "bold",
    color: "#2B6CB0",
    marginBottom: 3,
  },
  privacyBannerText: {
    fontSize: 12,
    color: "#2C5282",
    lineHeight: 17,
  },
  label: {
    fontSize: 13.5,
    fontWeight: "600",
    color: "#4A5568",
    marginBottom: 6,
  },
  rutLabelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  rutStatusText: {
    fontSize: 12,
    fontWeight: "bold",
    marginBottom: 6,
  },
  rutValid: {
    color: "#2F855A",
  },
  rutInvalid: {
    color: "#C53030",
  },
  cuentaRutShortcut: {
    fontSize: 12,
    fontWeight: "bold",
    color: "#3182CE",
    marginBottom: 6,
    textDecorationLine: "underline",
  },
  input: {
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 8,
    padding: 11,
    fontSize: 14.5,
    backgroundColor: "#F8FAFC",
    color: "#1A202C",
    marginBottom: 14,
  },
  inputError: {
    borderColor: "#E53E3E",
    backgroundColor: "#FFF5F5",
  },
  inputSuccess: {
    borderColor: "#38A169",
  },
  helperHint: {
    fontSize: 12,
    color: "#4A5568",
    marginTop: -10,
    marginBottom: 14,
    lineHeight: 16,
  },
  checkboxRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: "#F7FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 8,
    padding: 10,
    marginBottom: 10,
  },
  checkboxBox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: "#A0AEC0",
    backgroundColor: "#ffffff",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  checkboxBoxChecked: {
    backgroundColor: "#3182CE",
    borderColor: "#3182CE",
  },
  checkboxTick: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "bold",
  },
  checkboxLabel: {
    flex: 1,
    fontSize: 12,
    color: "#4A5568",
    lineHeight: 17,
  },
  privacyLinkBtn: {
    marginBottom: 14,
    alignSelf: "flex-start",
  },
  privacyLinkText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#3182CE",
    textDecorationLine: "underline",
  },
  actionsRow: {
    flexDirection: "row",
    gap: 10,
  },
  cancelBtn: {
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: "#EDF2F7",
    borderWidth: 1,
    borderColor: "#CBD5E0",
    alignItems: "center",
    justifyContent: "center",
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: "bold",
    color: "#4A5568",
  },
  saveBtn: {
    flex: 1,
    backgroundColor: "#3182CE",
    paddingVertical: 13,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  saveBtnSuccess: {
    backgroundColor: "#38A169",
  },
  saveBtnText: {
    color: "#ffffff",
    fontSize: 14.5,
    fontWeight: "bold",
  },
});
