/* Widget de don — euros fictifs vers le compte entreprise "Studios A&M"
   dans Crédit Domestique, la banque familiale fictive de Maël (projet Supabase séparé). */
(function () {
    const CREDIT_SUPABASE_URL = "https://zalvstnzvxdcibnbdbwm.supabase.co";
    const CREDIT_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_DR7KL1dgiv-y1wTXnA1X8Q_aeLSQ50H";
    const STUDIOS_ACCOUNT_ID = "studios-am";

    const sbCredit = supabase.createClient(CREDIT_SUPABASE_URL, CREDIT_SUPABASE_PUBLISHABLE_KEY);

    const codeForm = document.getElementById("codeForm");
    const codeInput = document.getElementById("expressCode");
    const codeSubmitBtn = document.getElementById("codeSubmitBtn");
    const step2 = document.getElementById("donStep2");
    const accountInfo = document.getElementById("donAccountInfo");
    const amountsWrap = document.getElementById("donAmounts");
    const customAmountInput = document.getElementById("customAmount");
    const donSubmitBtn = document.getElementById("donSubmitBtn");
    const changeCodeLink = document.getElementById("donChangeCode");
    const successBox = document.getElementById("donSuccess");
    const successAmountEl = document.getElementById("donSuccessAmount");
    const totalRaisedEl = document.getElementById("donTotalRaised");
    const messageEl = document.getElementById("message");

    let donor = null;
    let selectedAmountCents = null;

    function formatMoneyFR(cents) {
        const sign = cents < 0 ? "-" : "";
        const abs = Math.abs(cents);
        const euros = Math.floor(abs / 100);
        const centsPart = String(abs % 100).padStart(2, "0");
        const grouped = String(euros).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
        return `${sign}${grouped},${centsPart} €`;
    }

    function parseAmountToCents(value) {
        const trimmed = value.trim().replace(/\s/g, "").replace(",", ".");
        if (trimmed === "") return null;
        if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
        return Math.round(parseFloat(trimmed) * 100);
    }

    function setMessage(text) {
        messageEl.textContent = text || "";
    }

    codeForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const code = codeInput.value.trim();
        if (!/^\d{4}$/.test(code)) {
            setMessage("Entre un numéro express à 4 chiffres.");
            return;
        }

        setMessage("");
        codeSubmitBtn.disabled = true;
        codeSubmitBtn.textContent = "Vérification...";

        const { data, error } = await sbCredit
            .from("accounts")
            .select("id, holder_name, balance, archived")
            .eq("express_code", code)
            .maybeSingle();

        codeSubmitBtn.disabled = false;
        codeSubmitBtn.textContent = "Continuer";

        if (error) {
            setMessage("Erreur de connexion, réessaie.");
            return;
        }
        if (!data || data.archived) {
            setMessage("Numéro express non reconnu.");
            return;
        }

        donor = data;
        accountInfo.textContent = `${donor.holder_name} · solde ${formatMoneyFR(donor.balance)}`;
        codeForm.style.display = "none";
        step2.style.display = "block";
    });

    changeCodeLink.addEventListener("click", (event) => {
        event.preventDefault();
        donor = null;
        selectedAmountCents = null;
        codeInput.value = "";
        customAmountInput.value = "";
        Array.from(amountsWrap.children).forEach((b) => b.classList.remove("selected"));
        step2.style.display = "none";
        codeForm.style.display = "block";
        setMessage("");
    });

    amountsWrap.addEventListener("click", (event) => {
        const btn = event.target.closest("button[data-amount]");
        if (!btn) return;
        selectedAmountCents = parseInt(btn.dataset.amount, 10);
        customAmountInput.value = "";
        Array.from(amountsWrap.children).forEach((b) => b.classList.toggle("selected", b === btn));
    });

    customAmountInput.addEventListener("input", () => {
        Array.from(amountsWrap.children).forEach((b) => b.classList.remove("selected"));
        selectedAmountCents = null;
    });

    donSubmitBtn.addEventListener("click", async () => {
        const amount = selectedAmountCents ?? parseAmountToCents(customAmountInput.value);
        if (!donor || amount == null || amount <= 0) {
            setMessage("Choisis ou entre un montant valide.");
            return;
        }

        setMessage("");
        donSubmitBtn.disabled = true;
        donSubmitBtn.textContent = "Don en cours...";

        try {
            const [{ data: freshDonor, error: donorErr }, { data: studios, error: studiosErr }] = await Promise.all([
                sbCredit.from("accounts").select("id, balance").eq("id", donor.id).single(),
                sbCredit.from("accounts").select("id, balance").eq("id", STUDIOS_ACCOUNT_ID).single(),
            ]);
            if (donorErr || studiosErr) throw donorErr || studiosErr;

            const transactionId = crypto.randomUUID();
            const date = new Date().toISOString();
            const label = "Don · Studios A&M";
            const donorBalanceAfter = freshDonor.balance - amount;
            const studiosBalanceAfter = studios.balance + amount;

            const { error: entriesErr } = await sbCredit.from("entries").insert([
                {
                    id: crypto.randomUUID(),
                    account_id: donor.id,
                    date,
                    label,
                    kind: "payment",
                    debit: amount,
                    credit: null,
                    balance_after: donorBalanceAfter,
                    counterparty_id: STUDIOS_ACCOUNT_ID,
                    by_admin: false,
                    transaction_id: transactionId,
                },
                {
                    id: crypto.randomUUID(),
                    account_id: STUDIOS_ACCOUNT_ID,
                    date,
                    label,
                    kind: "payment",
                    debit: null,
                    credit: amount,
                    balance_after: studiosBalanceAfter,
                    counterparty_id: donor.id,
                    by_admin: false,
                    transaction_id: transactionId,
                },
            ]);
            if (entriesErr) throw entriesErr;

            const [{ error: updateDonorErr }, { error: updateStudiosErr }] = await Promise.all([
                sbCredit.from("accounts").update({ balance: donorBalanceAfter }).eq("id", donor.id),
                sbCredit.from("accounts").update({ balance: studiosBalanceAfter }).eq("id", STUDIOS_ACCOUNT_ID),
            ]);
            if (updateDonorErr || updateStudiosErr) throw updateDonorErr || updateStudiosErr;

            step2.style.display = "none";
            successBox.style.display = "block";
            successAmountEl.textContent = formatMoneyFR(amount);
            totalRaisedEl.textContent = `Les studios A&M ont maintenant ${formatMoneyFR(studiosBalanceAfter)} (fictifs) sur Crédit Domestique.`;
        } catch (e) {
            setMessage("Le don n'a pas pu être enregistré, réessaie.");
            donSubmitBtn.disabled = false;
            donSubmitBtn.textContent = "Faire le don";
        }
    });
})();
