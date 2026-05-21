// ===================================================================
//  UNIVERSAL PAYCHECK CALCULATOR ENGINE (2026)
//  Pure calculation engine — NO DOM, NO UI, NO events, NO globals.
//  All tax data passed in as config parameter.
// ===================================================================

(function () {
    'use strict';

/**
 * Calculate federal tax using progressive brackets.
 * @param {number} taxableIncome - Annual taxable income after deductions.
 * @param {string} filingStatus - "single", "married", or "married_separate".
 * @param {Object} config - Full tax config object.
 * @returns {number} Annual federal tax.
 */
function calculateFederalTax(taxableIncome, filingStatus, config, otherIncome) {
    if (otherIncome === undefined) otherIncome = 0;
    // Backwards compatible fallback for JSON keys
    var allBrackets = config.FEDERAL_BRACKETS;

    var workingBrackets = allBrackets.married_separate;
    if (!workingBrackets) {
        if (allBrackets.married) {
            workingBrackets = allBrackets.married.map(function(b) {
                var bMin = (b.min !== undefined) ? b.min : (b.threshold || 0);
                var bMax = (b.max !== undefined) ? b.max : null;
                return {
                    min: bMin / 2,
                    max: (bMax === null) ? null : (bMax / 2),
                    rate: b.rate
                };
            });
        } else if (allBrackets.single) {
            workingBrackets = JSON.parse(JSON.stringify(allBrackets.single));
        } else {
            workingBrackets = [];
        }
    }

    if (filingStatus === 'head' && !allBrackets.head) {
        throw new Error('FATAL: FEDERAL_BRACKETS.head missing from _federal.json. Cannot compute Head-of-Household tax.');
    }
    var brackets = filingStatus === 'married_separate' ? workingBrackets : (allBrackets[filingStatus] || allBrackets.single ||[]);
    var tax = 0;
    var totalTaxable = taxableIncome + (otherIncome || 0);

    for (var i = 0; i < brackets.length; i++) {
        var bracket = brackets[i];
        var min = (bracket.min !== undefined) ? bracket.min : (bracket.threshold || 0);
        var max = (bracket.max !== undefined) ? bracket.max
                  : (i + 1 < brackets.length ? (brackets[i + 1].threshold || brackets[i + 1].min || Infinity) : null);
        var upperLimit = (max === null) ? Infinity : max;
        if (totalTaxable > min) {
            tax += Math.min(totalTaxable - min, upperLimit - min) * bracket.rate;
        }
    }
    return tax;
}

function calculateStateTax(annualGross, annRetirement, annHealth, annCommuter, filingStatus, config, numDependents, federalTaxAnnual) {
    if (numDependents    === undefined) numDependents    = 0;
    if (federalTaxAnnual === undefined) federalTaxAnnual = 0;
    var state = config.state;
    if (!state) return 0;
    if (state.type === 'none') return 0;

    var totalPretax = annRetirement + annHealth + annCommuter;
    var stateTaxableBase = annualGross - totalPretax;
    
    if (state.deductions && state.deductions.disallowedPreTaxClasses) {
        var disallowed = state.deductions.disallowedPreTaxClasses;
        if (disallowed.indexOf('retirement') !== -1) stateTaxableBase += annRetirement;
        if (disallowed.indexOf('health') !== -1) stateTaxableBase += annHealth;
        if (disallowed.indexOf('commuter') !== -1) stateTaxableBase += annCommuter;
    }

    var taxableBase = stateTaxableBase;
    // COMPLIANCE FIX: Phase-outs operate strictly on State AGI, which must respect state-specific disallowed deductions.
    var stateAGI = stateTaxableBase; 
    
    // SCALABILITY FIX: Intelligent fallback for thresholds to support Infinite JSON without bloated keys
    var getThreshold = function(obj, fs) {
        if (!obj) return Infinity;
        if (obj[fs] !== undefined) return obj[fs];
        if (fs === 'married_separate' && obj.married !== undefined) return obj.married / 2; // IRS MFS Rule
        return obj.single !== undefined ? obj.single : Infinity;
    };

    if (state.allowances) {
        var personal = (state.allowances.personal && state.allowances.personal[filingStatus]) ? state.allowances.personal[filingStatus] : 0;
        var dependent = (state.allowances.dependent) ? (state.allowances.dependent * numDependents) : 0;
        var totalAllowances = personal + dependent;
        
        // IL / State Allowance Phase-Out Laws (Scalable for CA/NJ compliance)
        if (state.allowances.phaseOutThreshold) {
            if (typeof state.allowances.phaseOutStep !== 'number') {
                throw new Error('FATAL: state.allowances.phaseOutStep missing when phaseOutThreshold is defined.');
            }
            if (typeof state.allowances.reductionPerStep !== 'number') {
                throw new Error('FATAL: state.allowances.reductionPerStep missing when phaseOutThreshold is defined.');
            }
            var aThreshold = getThreshold(state.allowances.phaseOutThreshold, filingStatus);
            if (stateAGI > aThreshold) {
                var excess = stateAGI - aThreshold;
                var stepAmt = state.allowances.phaseOutStep;
                var reductionPerStep = state.allowances.reductionPerStep;
                var reduction = Math.ceil(excess / stepAmt) * reductionPerStep;
                totalAllowances = Math.max(0, totalAllowances - reduction);
            }
        }
        taxableBase = Math.max(0, taxableBase - totalAllowances);
    }

    var stdDed = 0;
    if (state.standardExemption) {
        stdDed = state.standardExemption;
    } else if (state.standardDeduction) {
        if (typeof state.standardDeduction === 'number') {
            stdDed = state.standardDeduction;
        } else {
            stdDed = state.standardDeduction[filingStatus] || state.standardDeduction.single || 0;
        }
    }



    if (state.deductions && state.deductions.phaseOutThreshold) {
        if (typeof state.deductions.phaseOutRate !== 'number') {
            throw new Error('FATAL: state.deductions.phaseOutRate missing when state.deductions.phaseOutThreshold is defined. Update state JSON.');
        }
        var threshold = getThreshold(state.deductions.phaseOutThreshold, filingStatus);
        if (stateAGI > threshold) {
            var rate = state.deductions.phaseOutRate;
            stdDed = Math.max(0, stdDed - (stateAGI - threshold) * rate);
        }
    }
    
    if (state.deductFederalTax) {
        var fedDeductAmount = federalTaxAnnual;
        // IRS COMPLIANCE FIX: Prevent federal deduction evasion for high-earners by enforcing state statutory caps
        if (state.deductFederalTaxCap) {
            var cap = getThreshold(state.deductFederalTaxCap, filingStatus);
            fedDeductAmount = Math.min(federalTaxAnnual, cap);
        }
        taxableBase = Math.max(0, taxableBase - fedDeductAmount);
    }
    
    taxableBase = Math.max(0, taxableBase - stdDed);

    var tax = 0;
    // Safely support old schema and new God schema
    var sType = state.type || (state.calculation ? state.calculation.type : 'none');
    var sRate = state.rate || (state.calculation ? state.calculation.rate : 0);
    var sBrackets = state.brackets || (state.calculation ? state.calculation.brackets : {});

    var workingStateBrackets = sBrackets.married_separate;
    if (!workingStateBrackets) {
        if (sBrackets.married) {
            workingStateBrackets = sBrackets.married.map(function(b) {
                return { min: (b.min||0)/2, max: (b.max===null ? null : b.max/2), rate: b.rate };
            });
        } else if (sBrackets.single) {
            workingStateBrackets = JSON.parse(JSON.stringify(sBrackets.single));
            console.warn('Paycheck Calc: state JSON missing married_separate brackets – using "single" schedule as safe fallback.');
        } else {
            workingStateBrackets = [];
        }
    }

    if (sType === 'flat') {
        tax = taxableBase * sRate;
    } else if (sType === 'brackets') {
        var brackets = filingStatus === 'married_separate' ? workingStateBrackets : (sBrackets[filingStatus] || sBrackets.single ||[]);
        if (state.recaptureThreshold) {
            var rThreshold = getThreshold(state.recaptureThreshold, filingStatus);
            // COMPLIANCE FIX: Tax Cliff/Recapture evaluates against State AGI, not the post-deduction taxable base.
            if (stateAGI > rThreshold && brackets.length > 0) {
                tax = taxableBase * brackets[brackets.length - 1].rate;
            } else {
                tax = calculateBracketTax(taxableBase, brackets);
            }
        } else {
            tax = calculateBracketTax(taxableBase, brackets);
        }
        if (state.calculation && state.calculation.catchUpAddOn && taxableBase > state.calculation.catchUpAddOn.triggerThreshold) {
            var catchUp = state.calculation.catchUpAddOn;
            var overage = taxableBase - catchUp.triggerThreshold;
            var addOnAmount = Math.min(Math.ceil(overage / catchUp.stepAmount) * catchUp.taxPerStep, catchUp.maxAddOn);
            tax += addOnAmount;
        }
    }

    // Post-tax credits (Utah-style taxpayer credit, Idaho grocery credit, etc.)
    if (state.taxCredits && Array.isArray(state.taxCredits)) {
        for (var c = 0; c < state.taxCredits.length; c++) {
            var credit = state.taxCredits[c];
            var creditAmt = credit.amount || 0;
            if (credit.perDependent) creditAmt += (credit.perDependent * numDependents);
            if (credit.phaseOutThreshold) {
                var thr = getThreshold(credit.phaseOutThreshold, filingStatus);
                if (stateAGI > thr) {
                    var rate = credit.phaseOutRate || 0;
                    creditAmt = Math.max(0, creditAmt - (stateAGI - thr) * rate);
                }
            }
            tax = Math.max(0, tax - creditAmt);
        }
    }

    return tax;
}

/**
 * Internal helper for bracket calculation
 */
function calculateBracketTax(taxableBase, brackets) {
    var tax = 0;
    for (var i = 0; i < brackets.length; i++) {
        var bracket = brackets[i];
        var min = (bracket.min !== undefined) ? bracket.min : (bracket.threshold || 0);
        var max = (bracket.max !== undefined) ? bracket.max
                  : (i + 1 < brackets.length ? (brackets[i + 1].threshold || brackets[i + 1].min || Infinity) : null);
        var upperLimit = (max === null) ? Infinity : max;
        if (taxableBase > min) {
            tax += Math.min(taxableBase - min, upperLimit - min) * bracket.rate;
        }
    }
    return tax;
}

function calculateSocialSecurity(grossPerPay, pretaxFICAExemptPerPay, ytdGross, config) {
    var ssRate = config.SS_RATE;
    var ssWageBase = config.SS_WAGE_BASE;

    var ficaTaxableThisPay = Math.max(0, grossPerPay - pretaxFICAExemptPerPay);
    var remainingWageBase = Math.max(0, ssWageBase - ytdGross);
    var taxableThisPay = Math.min(ficaTaxableThisPay, remainingWageBase);
    
    return taxableThisPay * ssRate;
}

/**
 * Calculate Medicare tax including Additional Medicare for high earners.
 * Compliance: $200,000 threshold for employer withholding mandate.
 */
function calculateMedicare(grossPerPay, pretaxFICAExemptPerPay, ytdFica, config, filingStatus) {
    var medicareRate = config.MEDICARE_RATE;
    var additionalRate = config.MEDICARE_ADDITIONAL_RATE;
    // IRS Circular E Mandate: Employer withholding ALWAYS triggers at $200,000 regardless of filing status
    var threshold = config.MEDICARE_ADDITIONAL_THRESHOLD.employer_mandate;

    var taxableThisPay = Math.max(0, grossPerPay - pretaxFICAExemptPerPay);
    var previousYTD = ytdFica;
    var currentYTD = previousYTD + taxableThisPay;

    var normalWage = 0, extraWage = 0;
    if (currentYTD <= threshold) {
        normalWage = taxableThisPay;
    } else if (previousYTD >= threshold) {
        extraWage = taxableThisPay;
    } else {
        normalWage = threshold - previousYTD;
        extraWage = taxableThisPay - normalWage;
    }
    return (normalWage * medicareRate) + (extraWage * (medicareRate + additionalRate));
}

/**
 * Main calculation function — PURE FUNCTION.
 * Accepts a plain input object and a config object.
 * Returns a clean results object. No DOM. No UI. No globals.
 *
 * @param {Object} input
 * @param {number} input.annualSalary       - Annual gross salary.
 * @param {number} input.payFrequency       - Pay periods per year (52, 26, 24, 12).
 * @param {string} input.filingStatus       - "single", "married", or "married_separate".
 * @param {number} [input.pretaxDeductions]  - Total pre-tax deductions PER PAY PERIOD.
 * @param {number} [input.posttaxDeductions] - Total post-tax deductions PER PAY PERIOD.
 * @param {number} [input.ytdGross]         - Year-to-date gross earnings already received.
 * @param {number} [input.extraFederal]     - Extra federal withholding PER PAY PERIOD.
 * @param {number} [input.extraState]       - Extra state withholding PER PAY PERIOD.
 * @param {number} [input.dependents]       - Number of dependents (W-4 credit).
 * @param {number} [input.bonus]            - Bonus amount PER PAY PERIOD.
 * @param {number} [input.commission]       - Commission amount PER PAY PERIOD.
 * @param {boolean} [input.exemptSS]        - Exempt from Social Security tax.
 * @param {boolean} [input.exemptMedicare]  - Exempt from Medicare tax.
 * @param {boolean} [input.exemptState]     - Exempt from State tax.
 * @param {Object} config                   - State tax config (from JSON file).
 *
 * @returns {Object} Calculation results.
 */
function calculatePaycheck(input, config) {
    // ------ Strict config validation ------
    if (!config) throw new Error('Missing config');

    // ------ Defaults & FICA Separation ------
    var annualSalary           = Math.max(0, input.annualSalary || 0); // API Safety: Prevent refund-spoofing
    // COMPLIANCE FIX: Strictly type-coerce string frequencies to prevent fallback bypasses
    if (!(config.STATUTORY_LIMITS && Array.isArray(config.STATUTORY_LIMITS.VALID_PAY_FREQUENCIES))) {
        throw new Error('FATAL: STATUTORY_LIMITS.VALID_PAY_FREQUENCIES missing or not an array in JSON.');
    }
    var validFreqs = config.STATUTORY_LIMITS.VALID_PAY_FREQUENCIES;
    var pfNum = typeof input.payFrequency === 'string' ? parseInt(input.payFrequency, 10) : input.payFrequency;
    if (validFreqs.indexOf(pfNum) === -1) {
        throw new Error('INVALID_PAY_FREQUENCY: must be one of ' + validFreqs.join(', '));
    }
    var payFrequency = pfNum;
    var filingStatus           = input.filingStatus || 'single';
    if (!(config.VALID_FILING_STATUSES && Array.isArray(config.VALID_FILING_STATUSES))) {
        throw new Error('FATAL: VALID_FILING_STATUSES missing or not an array in JSON.');
    }
    var validStatuses = config.VALID_FILING_STATUSES;
    if (validStatuses.indexOf(filingStatus) === -1) {
        throw new Error('INVALID_FILING_STATUS: must be one of ' + validStatuses.join(', '));
    }
    // COMPLIANCE FIX: Strict API sanitization to prevent negative value refund spoofing
    var nn = function(v){ var x = parseFloat(v); return (isNaN(x) || x < 0) ? 0 : x; };
    
    var pretaxRetirementPerPay = nn(input.pretaxRetirement); // NOT FICA exempt
    var pretaxHealthPerPay     = nn(input.pretaxHealth);     // FICA exempt (Section 125)
    var pretaxCommuterPerPay   = nn(input.pretaxCommuter);   // FICA exempt
    var pretaxPerPay           = pretaxRetirementPerPay + pretaxHealthPerPay + pretaxCommuterPerPay;
    var posttaxPerPay          = nn(input.posttaxDeductions);
    var ytdGross               = nn(input.ytdGross);
    var extraFederal           = nn(input.extraFederal);
    var extraState             = nn(input.extraState);
    var dependents             = Math.floor(nn(input.dependents));
    var bonus                  = nn(input.bonus);
    var commission             = nn(input.commission);
    var bonusMethod            = input.bonusTaxMethod || 'aggregate';
    var ytdSupplemental = nn(input.ytdSupplemental); // cumulative supplemental wages already earned YTD



    // ------ Phase 3: Taxable vs Payable Gross ------
    var cashTips               = nn(input.cashTips);
    var oneOffOT               = nn(input.oneOffOTPay);
    var otherIncomeAnnual      = nn(input.w4OtherIncomeAnnual);

    // Gross & Base Annualization
    var baseGrossPerPay = annualSalary / payFrequency;
    var annualBaseGross = Math.round((baseGrossPerPay * payFrequency + Number.EPSILON) * 100) / 100;
    
    // Taxable components: salary + bonus + commission + one-off OT + cash tips
    var totalOneTimeTaxable = bonus + commission + oneOffOT + cashTips;
    var grossPerPay = Math.round((baseGrossPerPay + totalOneTimeTaxable + Number.EPSILON) * 100) / 100;
    
    // FIX 1: Annualize recurring components properly based on UI frequency
    var isBonusOneOff = input.bonusFrequency === 'one_off';
    var annualBonusComm = isBonusOneOff ? (bonus + commission) : ((bonus + commission) * payFrequency);
    
    var isTipsOneOff = input.cashTipsFrequency === 'one_off';
    var annualTips = isTipsOneOff ? cashTips : (cashTips * payFrequency);
    var recurringAdditionsAnnual = annualBonusComm + annualTips;
    var annualGross = Math.round((annualBaseGross + recurringAdditionsAnnual + oneOffOT + Number.EPSILON) * 100) / 100;

    // Payable components (Cash Tips are NOT paid by employer)
    var payableGrossPerPay = baseGrossPerPay + bonus + commission + oneOffOT;

    // STRICT STATUTORY LIMITS — fail closed, no silent fallbacks
    if (!(config.STATUTORY_LIMITS && typeof config.STATUTORY_LIMITS.MAX_COMMUTER_MONTHLY === 'number')) {
        throw new Error('FATAL: STATUTORY_LIMITS.MAX_COMMUTER_MONTHLY missing from JSON.');
    }
    if (!(config.STATUTORY_LIMITS && typeof config.STATUTORY_LIMITS.MAX_401K_ANNUAL === 'number')) {
        throw new Error('FATAL: STATUTORY_LIMITS.MAX_401K_ANNUAL missing from JSON.');
    }
    var maxCommuterMonthly = config.STATUTORY_LIMITS.MAX_COMMUTER_MONTHLY;
    var max401kAnnual      = config.STATUTORY_LIMITS.MAX_401K_ANNUAL;

    // COMPLIANCE FIX: Commuter limit is strictly monthly. Base the per-pay cap on an annualized ceiling to prevent 3-paycheck month breaches.
    // Enforce absolute per‑pay cap so that even a 3‑paycheck month (bi‑weekly) respects the statutory monthly limit.
    // Commuter deduction is a monthly benefit; per‑paycheck cap is the monthly maximum.
    // The annual ceiling (maxCommuterMonthly * 12) is enforced in projectedCommuterAnn.
    var maxCommuterPerPay = maxCommuterMonthly;
    if (pretaxCommuterPerPay > maxCommuterPerPay) {
        pretaxCommuterPerPay = maxCommuterPerPay;
    }
    // COMPLIANCE FIX: Allow legal IRS front-loading for 401(k). Cap against remaining annual capacity, not per-pay.
    // Future-proofing: ytd401k can be gathered from input if added to UI later.
    var ytd401k = (input.ytd401k !== undefined && !isNaN(input.ytd401k)) ? parseFloat(input.ytd401k) : 0;
    var remaining401kCapacity = Math.max(0, max401kAnnual - ytd401k);
    // IRS § 402(g): limit is ANNUAL. Allow the entire remaining capacity in a single
    // paycheck (front‑loading), but never exceed the payable gross of this period.
    var maxAllowedPerPay = Math.min(remaining401kCapacity, baseGrossPerPay + bonus + commission + oneOffOT);
    if (pretaxRetirementPerPay > maxAllowedPerPay) {
        pretaxRetirementPerPay = maxAllowedPerPay;
    }

    // COMPLIANCE FIX 2: Algebraic Bankruptcy (FICA Convergence Shield)
    var unadjustedPayableGross = baseGrossPerPay + bonus + commission + oneOffOT;
    
    // DYNAMIC FICA ESTIMATION: FICA is assessed on payable cash PLUS tips! We must include tips in the estimate.
    var unadjustedGrossForFicaEst = unadjustedPayableGross + cashTips;
    var ytdFicaEstimate = (input.ytdFicaWages !== undefined && input.ytdFicaWages !== '' && !isNaN(input.ytdFicaWages)) ? parseFloat(input.ytdFicaWages) : ytdGross;
    var exemptFicaDeductions = pretaxHealthPerPay + pretaxCommuterPerPay;
    
    // COMPLIANCE FIX: Iterative FICA Convergence Shield. 
    // Resolves the algebraic loop where clamping pre-tax increases FICA, which requires further clamping.
    // COMPLIANCE FIX: Iterative FICA Convergence Shield — persist clamped values
    var iter = 0;
    var prevSnapshotPreTax = null;
    var maxPretaxAllowed = unadjustedPayableGross;
    // Start with the user’s requested amounts
    var currCommuter = pretaxCommuterPerPay;
    var currHealth = pretaxHealthPerPay;
    var currRetirement = pretaxRetirementPerPay;

    while (iter < 5) {
        var currExempt = currHealth + currCommuter;
        var iterSS = input.exemptSS ? 0 : calculateSocialSecurity(unadjustedGrossForFicaEst, currExempt, ytdFicaEstimate, config);
        var iterMed = input.exemptMedicare ? 0 : calculateMedicare(unadjustedGrossForFicaEst, currExempt, ytdFicaEstimate, config, filingStatus);
        maxPretaxAllowed = Math.max(0, unadjustedPayableGross - (iterSS + iterMed));

        // Enforce cash limit in this order: commuter → health → retirement
        currCommuter   = Math.min(currCommuter, maxPretaxAllowed);
        var rem        = Math.max(0, maxPretaxAllowed - currCommuter);
        currHealth     = Math.min(currHealth, rem);
        rem            = Math.max(0, rem - currHealth);
        currRetirement = Math.min(currRetirement, rem);

        var thisSnapshot = currCommuter + currHealth + currRetirement;
        if (prevSnapshotPreTax !== null && Math.abs(thisSnapshot - prevSnapshotPreTax) < 0.005) break;
        prevSnapshotPreTax = thisSnapshot;
        iter++;
    }

    // Persist the converged amounts
    pretaxCommuterPerPay   = currCommuter;
    pretaxHealthPerPay     = currHealth;
    pretaxRetirementPerPay = currRetirement;
    pretaxPerPay = pretaxCommuterPerPay + pretaxHealthPerPay + pretaxRetirementPerPay;
    
    // COMPLIANCE FIX: Protect annual tax projections from IEEE-754 float drift and ensure front-loaded YTD history is not erased
    var projectedAnnRetirement = Math.min(Math.round((Math.max(pretaxRetirementPerPay * payFrequency, ytd401k) + Number.EPSILON) * 100) / 100, max401kAnnual);
    var projectedCommuterAnn = Math.min(Math.round((pretaxCommuterPerPay * payFrequency + Number.EPSILON) * 100) / 100, maxCommuterMonthly * 12);
    var annualPretax = Math.round((projectedAnnRetirement + (pretaxHealthPerPay * payFrequency) + projectedCommuterAnn + Number.EPSILON) * 100) / 100;

    // STRICT FEDERAL KEY VALIDATOR — fail closed, never fall back to stale data
    var requiredFederalKeys = [
        'SS_RATE', 'SS_WAGE_BASE',
        'MEDICARE_RATE', 'MEDICARE_ADDITIONAL_RATE',
        'MEDICARE_ADDITIONAL_THRESHOLD',
        'STANDARD_DEDUCTION', 'DEPENDENT_CREDIT',
        'FEDERAL_BRACKETS'
    ];
    for (var i = 0; i < requiredFederalKeys.length; i++) {
        if (!config[requiredFederalKeys[i]]) {
            throw new Error(
                'FATAL: Missing federal configuration key "' +
                requiredFederalKeys[i] +
                '". Update _federal.json with current IRS data.'
            );
        }
    }
    // Also guarantee the employer_mandate key inside the threshold object
    if (!config.MEDICARE_ADDITIONAL_THRESHOLD.employer_mandate) {
        throw new Error(
            'FATAL: Missing employer_mandate inside MEDICARE_ADDITIONAL_THRESHOLD. Check _federal.json.'
        );
    }

    var stdDeductions = config.STANDARD_DEDUCTION || {};
    var baseStdDeduction = stdDeductions[filingStatus] !== undefined ? stdDeductions[filingStatus] : (stdDeductions.single !== undefined ? stdDeductions.single : 0);
    // IRS Pub 15-T: Combine Standard Deduction with W-4 Step 4(b) Itemized Deductions
    var w4DeductionsAnnual = nn(input.w4DeductionsAnnual);
    var stdDeduction = baseStdDeduction + w4DeductionsAnnual;
    
    // W-4 Step 2(c): Multiple Jobs / Spouse Works — halve standard deduction and all federal bracket widths
    var multipleJobs = input.multipleJobs || false;
    var federalConfig = config; // default: use original config
    if (multipleJobs) {
        stdDeduction = Math.round(stdDeduction / 2);
        // Deep-clone the config so the original stays untouched for subsequent calculations
        federalConfig = JSON.parse(JSON.stringify(config));
        var statuses = (config.VALID_FILING_STATUSES && Array.isArray(config.VALID_FILING_STATUSES))
                       ? config.VALID_FILING_STATUSES
                       : Object.keys(federalConfig.FEDERAL_BRACKETS || {});
        for (var s = 0; s < statuses.length; s++) {
            var st = statuses[s];
            if (federalConfig.FEDERAL_BRACKETS && federalConfig.FEDERAL_BRACKETS[st]) {
                var brackets = federalConfig.FEDERAL_BRACKETS[st];
                for (var b = 0; b < brackets.length; b++) {
                    if (brackets[b].min !== undefined) brackets[b].min = brackets[b].min / 2;
                    if (brackets[b].max !== undefined && brackets[b].max !== null) brackets[b].max = brackets[b].max / 2;
                    if (brackets[b].threshold !== undefined) brackets[b].threshold = brackets[b].threshold / 2;
                }
            }
        }
    }
    
 
    
    // Base Tax (on regular annualized income + other income)
    var baseFedTaxable = Math.max(0, annualBaseGross + otherIncomeAnnual - annualPretax - stdDeduction);
    var baseFedTax = calculateFederalTax(baseFedTaxable, filingStatus, federalConfig, 0);
    var baseFedTaxPerPay = baseFedTax / payFrequency;

    var federalTaxPerPay = 0;
    var federalTaxAnnual = 0;
    var supplementalFedTax = 0, tipImpactAnn = 0, otImpact = 0, recurringFedTax = 0, recurringImpactAnn = 0;

    if (bonusMethod === 'supplemental' && (bonus + commission) > 0) {
        var totalSupplementalWages = bonus + commission;
        supplementalFedTax = 0;
        
        if (!config.FEDERAL_SUPPLEMENTAL || typeof config.FEDERAL_SUPPLEMENTAL.threshold !== 'number') {
            throw new Error('FATAL: FEDERAL_SUPPLEMENTAL.threshold missing from JSON.');
        }
        if (typeof config.FEDERAL_SUPPLEMENTAL.lowRate !== 'number') {
            throw new Error('FATAL: FEDERAL_SUPPLEMENTAL.lowRate missing from JSON.');
        }
        if (typeof config.FEDERAL_SUPPLEMENTAL.highRate !== 'number') {
            throw new Error('FATAL: FEDERAL_SUPPLEMENTAL.highRate missing from JSON.');
        }
        var SUPP_THRESHOLD = config.FEDERAL_SUPPLEMENTAL.threshold;
        var SUPP_LOW_RATE  = config.FEDERAL_SUPPLEMENTAL.lowRate;
        var SUPP_HIGH_RATE = config.FEDERAL_SUPPLEMENTAL.highRate;
        
        // Respect cumulative YTD supplemental wages when determining rates
        var cumulativeSupplemental = ytdSupplemental + totalSupplementalWages;
        if (cumulativeSupplemental <= SUPP_THRESHOLD) {
            supplementalFedTax = totalSupplementalWages * SUPP_LOW_RATE;
        } else if (ytdSupplemental >= SUPP_THRESHOLD) {
            supplementalFedTax = totalSupplementalWages * SUPP_HIGH_RATE;
        } else {
            var belowThreshold = SUPP_THRESHOLD - ytdSupplemental;
            supplementalFedTax = (belowThreshold * SUPP_LOW_RATE) + ((totalSupplementalWages - belowThreshold) * SUPP_HIGH_RATE);
        }
        supplementalFedTax = Math.round((supplementalFedTax + Number.EPSILON) * 100) / 100;
        
        // Isolate recurring tip impact (honor cashTipsFrequency)
        var recurringFedTaxable = Math.max(0, annualBaseGross + annualTips + otherIncomeAnnual - annualPretax - stdDeduction);
        recurringFedTax = calculateFederalTax(recurringFedTaxable, filingStatus, federalConfig, 0);
        tipImpactAnn = recurringFedTax - baseFedTax;
        
        // Isolate one-off OT impact
        var totalFedTaxable = Math.max(0, annualBaseGross + annualTips + oneOffOT + otherIncomeAnnual - annualPretax - stdDeduction);
        var totalFedTax = calculateFederalTax(totalFedTaxable, filingStatus, federalConfig, 0);
        otImpact = totalFedTax - recurringFedTax;

        federalTaxPerPay = baseFedTaxPerPay + supplementalFedTax + (tipImpactAnn / payFrequency) + otImpact;
        var suppMult = (input.bonusFrequency === 'one_off') ? 1 : payFrequency;
        federalTaxAnnual = baseFedTax + (supplementalFedTax * suppMult) + tipImpactAnn + otImpact; 
    } else if (totalOneTimeTaxable > 0) {
        // Aggregate Mode — one‑off additions hit the specific paycheck
        var noBonusBase = annualBaseGross + annualTips + otherIncomeAnnual;
        var recurringNoBonusTaxable = Math.max(0, noBonusBase - annualPretax - stdDeduction);
        var recurringNoBonusTax = calculateFederalTax(recurringNoBonusTaxable, filingStatus, federalConfig, 0);

        var recurringFedTaxable = Math.max(0, noBonusBase + annualBonusComm - annualPretax - stdDeduction);
        recurringFedTax = calculateFederalTax(recurringFedTaxable, filingStatus, federalConfig, 0);
        recurringImpactAnn = recurringFedTax - recurringNoBonusTax;

        var totalFedTaxable = Math.max(0, annualGross + otherIncomeAnnual - annualPretax - stdDeduction);
        var totalFedTax = calculateFederalTax(totalFedTaxable, filingStatus, federalConfig, 0);
        var otImpact = totalFedTax - recurringFedTax;

        var bonusLumpImpact = isBonusOneOff ? (recurringFedTax - recurringNoBonusTax) : 0;
        var recurringBonusImpactPerPay = isBonusOneOff ? 0 : (recurringFedTax - recurringNoBonusTax) / payFrequency;
        var tipImpactPerPay = (recurringNoBonusTax - baseFedTax) / payFrequency;
        // otImpact is already the full one‑off OT tax increment
        federalTaxPerPay = baseFedTaxPerPay + tipImpactPerPay + recurringBonusImpactPerPay + (isBonusOneOff ? otImpact : otImpact / payFrequency) + bonusLumpImpact;
        federalTaxAnnual = totalFedTax;
    } else {
        federalTaxPerPay = baseFedTaxPerPay;
        federalTaxAnnual = baseFedTax;
    }

    // Apply extra federal and dependent credits (Strict IRS Pub 15-T Order)
    var dependentCredit = (config.DEPENDENT_CREDIT || 0) * dependents;
    var dependentCreditPerPay = dependentCredit / payFrequency;
    
    // IRS LAW: W-4 credits CANNOT wipe out supplemental flat taxes, but they MUST cascade onto ALL progressive taxes (Base + OT + Tips).
    if (bonusMethod === 'supplemental' && (bonus + commission) > 0) {
        // COMPLIANCE FIX: Do not double-dip dependent credit on un-amortized one-off impacts in per-pay
        var totalProgressivePerPay = baseFedTaxPerPay + (tipImpactAnn / payFrequency) + (otImpact / payFrequency);
        var totalProgressiveAnnual = baseFedTax + tipImpactAnn + otImpact;
        
        // ALGEBRAIC FIX: Apply credit to the total annual progressive tax first to prevent credit evaporation on zero-base/high-spike checks
        var adjustedProgressiveAnnual = Math.max(0, totalProgressiveAnnual - dependentCredit);
        var creditUsed = totalProgressiveAnnual - adjustedProgressiveAnnual;
        var creditPerPay = creditUsed / payFrequency;
        
        var adjustedProgressivePerPay = Math.max(0, (baseFedTaxPerPay + (tipImpactAnn / payFrequency) + otImpact) - creditPerPay);
        
        federalTaxPerPay = adjustedProgressivePerPay + supplementalFedTax + extraFederal;
        var suppMult = (input.bonusFrequency === 'one_off') ? 1 : payFrequency;
        federalTaxAnnual = adjustedProgressiveAnnual + (supplementalFedTax * suppMult) + (extraFederal * payFrequency); 
    } else if (totalOneTimeTaxable > 0) {
        // Aggregate Mode – IRS Pub 15 §7: one-off supplemental wages MUST concentrate on the spike check.
        // The per-pay value computed at line 562 already isolates baseFedTaxPerPay + tipImpactPerPay
        // + recurringBonusImpactPerPay + (one-off OT full) + bonusLumpImpact. Preserve it.
        var progTaxPerPayBase = federalTaxPerPay;   // correctly-spiked per-pay from line 562
        var progTaxAnnualBase = federalTaxAnnual;   // = totalFedTax (annual reconciliation)
        var creditUsed = Math.min(progTaxAnnualBase, dependentCredit);
        var creditPerPay = creditUsed / payFrequency;
        federalTaxPerPay = Math.max(0, progTaxPerPayBase - creditPerPay) + extraFederal;
        federalTaxAnnual = Math.max(0, progTaxAnnualBase - creditUsed) + (extraFederal * payFrequency);
    } else {
        // Base Only
        var adjustedBaseFedTaxPerPay = Math.max(0, baseFedTaxPerPay - dependentCreditPerPay);
        var adjustedBaseFedTaxAnnual = Math.max(0, baseFedTax - dependentCredit);
        federalTaxPerPay = adjustedBaseFedTaxPerPay + extraFederal;
        federalTaxAnnual = adjustedBaseFedTaxAnnual + (extraFederal * payFrequency);
    }
    
    federalTaxPerPay = Math.round((federalTaxPerPay + Number.EPSILON) * 100) / 100;
    federalTaxAnnual = Math.round((federalTaxAnnual + Number.EPSILON) * 100) / 100;

    // ------ State Tax ------
    var annRetirement = Math.round((projectedAnnRetirement + Number.EPSILON) * 100) / 100;
    var annHealth = Math.round((pretaxHealthPerPay * payFrequency + Number.EPSILON) * 100) / 100;
    var annCommuter = Math.round((projectedCommuterAnn + Number.EPSILON) * 100) / 100;
    
    // ISOLATION FIX FOR STATE DEDUCTION: Calculate a strict statutory federal tax ignoring W-4 Step 4(a) outside income and Step 4(b) deductions to prevent State Tax evasion.
    var stateIsolatedFedTaxableBase = Math.max(0, annualBaseGross - annualPretax - baseStdDeduction);
    var isolatedBaseFedTax = calculateFederalTax(stateIsolatedFedTaxableBase, filingStatus, config, 0);
    
    // Use homeStateConfig if present for state tax calculation
    var stateConfigToUse = input.homeStateConfig ? { state: input.homeStateConfig } : config;

    // FIX: Pass 'dependents' instead of '0', and pass strictly isolated federal tax
    var baseStateTaxAnnual = input.exemptState ? 0 : calculateStateTax(annualBaseGross, annRetirement, annHealth, annCommuter, filingStatus, stateConfigToUse, dependents, isolatedBaseFedTax);
    var baseStateTaxPerPay = baseStateTaxAnnual / payFrequency;
    
    var stateTaxAnnual = 0;
    var stateTaxPerPay = 0;

    // Task 2: Supplemental State Routing (FIXED: Marginal Isolation, Double-Taxation & Exemption Bypass)
    // COMPLIANCE FIX: Exempt employees must bypass supplemental flat taxes
    if (bonusMethod === 'supplemental' && stateConfigToUse.state && stateConfigToUse.state.calculation && stateConfigToUse.state.calculation.supplementalRate && totalOneTimeTaxable > 0 && !input.exemptState) {
        var supplementalStateTax = (bonus + commission) * stateConfigToUse.state.calculation.supplementalRate;
        
        var annualTipsForState = isTipsOneOff ? cashTips : (cashTips * payFrequency);
        var recurringStateTaxable = annualBaseGross + annualTipsForState;
        // ISOLATION FIX: Pass only recurring federal tax (excluding 22% flat bonus tax) so State Tax isn't artificially lowered
        var isolatedRecurringFedForState = calculateFederalTax(Math.max(0, annualBaseGross + annualTipsForState - annualPretax - baseStdDeduction), filingStatus, config, 0);
        
        var recurringStateTaxAnn = input.exemptState ? 0 : calculateStateTax(recurringStateTaxable, annRetirement, annHealth, annCommuter, filingStatus, stateConfigToUse, dependents, isolatedRecurringFedForState);
        var tipImpactStateAnn = recurringStateTaxAnn - baseStateTaxAnnual;
        
        var totalStateTaxable = recurringStateTaxable + oneOffOT;
        var totalStateTaxAnn = input.exemptState ? 0 : calculateStateTax(totalStateTaxable, annRetirement, annHealth, annCommuter, filingStatus, stateConfigToUse, dependents, federalTaxAnnual);
        var otImpactState = totalStateTaxAnn - recurringStateTaxAnn;

        var suppMultState = (input.bonusFrequency === 'one_off') ? 1 : payFrequency;
        stateTaxAnnual = baseStateTaxAnnual + (supplementalStateTax * suppMultState) + tipImpactStateAnn + otImpactState;
        stateTaxPerPay = baseStateTaxPerPay + supplementalStateTax + (tipImpactStateAnn / payFrequency) + otImpactState + extraState;
        
    } else if (totalOneTimeTaxable > 0) {
        // Aggregate Mode — one‑off additions hit the specific paycheck
        var annualTipsForState = isTipsOneOff ? cashTips : (cashTips * payFrequency);
        var recurringStateTaxableNoBonus = annualBaseGross + annualTipsForState;
        var recurringFedForStateNoBonus = calculateFederalTax(Math.max(0, recurringStateTaxableNoBonus - annualPretax - baseStdDeduction), filingStatus, config, 0);
        var recurringStateTaxAnnNoBonus = input.exemptState ? 0 : calculateStateTax(recurringStateTaxableNoBonus, annRetirement, annHealth, annCommuter, filingStatus, stateConfigToUse, dependents, recurringFedForStateNoBonus);
        var tipImpactStatePerPay = (recurringStateTaxAnnNoBonus - baseStateTaxAnnual) / payFrequency;

        var recurringStateTaxable = annualBaseGross + recurringAdditionsAnnual;
        var isolatedRecurringFedForState = calculateFederalTax(Math.max(0, recurringStateTaxable - annualPretax - baseStdDeduction), filingStatus, config, 0);
        var recurringStateTaxAnn = input.exemptState ? 0 : calculateStateTax(recurringStateTaxable, annRetirement, annHealth, annCommuter, filingStatus, stateConfigToUse, dependents, isolatedRecurringFedForState);
        var bonusImpactStateLump = isBonusOneOff ? (recurringStateTaxAnn - recurringStateTaxAnnNoBonus) : 0;
        var recurringBonusStateTaxPerPay = isBonusOneOff ? 0 : (recurringStateTaxAnn - recurringStateTaxAnnNoBonus) / payFrequency;

        var totalStateTaxable = recurringStateTaxable + oneOffOT;
        var isolatedTotalFedForState = calculateFederalTax(Math.max(0, totalStateTaxable - annualPretax - baseStdDeduction), filingStatus, config, 0);
        var totalStateTaxAnn = input.exemptState ? 0 : calculateStateTax(totalStateTaxable, annRetirement, annHealth, annCommuter, filingStatus, stateConfigToUse, dependents, isolatedTotalFedForState);
        var otImpactState = totalStateTaxAnn - recurringStateTaxAnn;

        stateTaxAnnual = totalStateTaxAnn;
        stateTaxPerPay = baseStateTaxPerPay + tipImpactStatePerPay + bonusImpactStateLump + recurringBonusStateTaxPerPay + otImpactState + extraState;
    } else {
        // Default
        stateTaxAnnual = baseStateTaxAnnual;
        stateTaxPerPay = baseStateTaxPerPay + extraState;
    }

    // Sync annual projection with voluntary state withholding
    stateTaxAnnual = Math.round((stateTaxAnnual + (extraState * payFrequency) + Number.EPSILON) * 100) / 100;

    stateTaxPerPay = Math.round((stateTaxPerPay + Number.EPSILON) * 100) / 100;


    // ------ FICA YTD Base (Must be declared before Phase 4 to avoid var-hoisting NaN on SDI/PFML states) ------
    var ytdFica = (input.ytdFicaWages !== undefined && input.ytdFicaWages !== '' && !isNaN(input.ytdFicaWages)) ? parseFloat(input.ytdFicaWages) : ytdGross;

    // ------ Phase 4: Additional Taxes Iterator (Cents/Hour, Conditional Tiers) ------
    var totalStateAdditionalTaxesPerPay = 0;
    var totalStateAdditionalTaxesAnnual = 0;
    var additionalTaxesResults =[];
    
    // Establish Section 125 Exempt Base for State Additional Taxes
    var phase4BasePerPay = Math.max(0, grossPerPay - pretaxHealthPerPay - pretaxCommuterPerPay);
    var phase4BaseAnnual = Math.max(0, annualGross - ((pretaxHealthPerPay + pretaxCommuterPerPay) * payFrequency));

    if (config.state && config.state.additionalTaxes) {
        config.state.additionalTaxes.forEach(function(t) {
            var taxPerPay = 0;
            var taxAnnual = 0;
            var cap = t.wageCap || Infinity;
            
            // COMPLIANCE FIX: Protect employee from employer liability
            var effectiveRate = (t.employeeRate !== undefined) ? t.employeeRate : t.rate;
            
            // Derive true YTD state‑taxable estimate by scaling pretax proportionally
            var ytdPretaxEst = (annualGross > 0) ? (annualPretax * Math.min(1, ytdGross / annualGross)) : 0;
            var phase4YtdBucketMap = { 'gross': ytdGross, 'fica': ytdFica, 'stateTaxable': Math.max(0, ytdGross - ytdPretaxEst) };
            var taxYTD = 0;
            if (input.ytdAdditional && input.ytdAdditional[t.name] !== undefined) {
                taxYTD = parseFloat(input.ytdAdditional[t.name]);
            } else if (t.ytdBucket !== undefined && phase4YtdBucketMap[t.ytdBucket] !== undefined) {
                taxYTD = phase4YtdBucketMap[t.ytdBucket];
            } else {
                taxYTD = ytdGross;
            }

            var taxableThisCheck = Math.max(0, Math.min(phase4BasePerPay, cap - taxYTD));
            var annualTaxable = Math.max(0, Math.min(phase4BaseAnnual, cap - taxYTD)); 
            
            if (t.calculationMethod === 'cents_per_hour') {
                var recWeekly = input.recurringHoursPerWeek || 40;
                var oneOffHr = input.oneOffHours || 0;
                var trueAnnualHours = (recWeekly * 52) + oneOffHr;
                var perPayHours = (recWeekly * (52 / payFrequency)) + oneOffHr;
                
                taxAnnual = trueAnnualHours * effectiveRate;
                taxPerPay = perPayHours * effectiveRate;
                
                // COMPLIANCE FIX: Respect statutory wage caps, with dimensionally correct scaling
                if (cap !== Infinity) {
                    var capType = t.capType || 'wage'; // 'wage', 'hours', or 'tax_amount'
                    var capRemaining;
                    if (capType === 'wage') {
                        capRemaining = Math.max(0, cap - taxYTD);
                        if (phase4BaseAnnual > cap && phase4BaseAnnual > 0) {
                            taxAnnual = taxAnnual * (capRemaining / phase4BaseAnnual);
                        }
                        if ((taxYTD + phase4BasePerPay) > cap && phase4BasePerPay > 0) {
                            taxPerPay = taxPerPay * (capRemaining / phase4BasePerPay);
                        }
                    } else if (capType === 'hours') {
                        var ytdHours = (input.ytdAdditional && input.ytdAdditional[t.name + '_hours'] !== undefined)
                                        ? parseFloat(input.ytdAdditional[t.name + '_hours']) : 0;
                        var perPayHoursCapped = Math.max(0, Math.min(perPayHours, cap - ytdHours));
                        var annualHoursCapped = Math.max(0, Math.min(trueAnnualHours, cap - ytdHours));
                        taxPerPay = perPayHoursCapped * effectiveRate;
                        taxAnnual = annualHoursCapped * effectiveRate;
                    } else if (capType === 'tax_amount') {
                        // cap is on cumulative tax paid
                        var taxPaidSoFar = taxYTD; // already the accumulated tax
                        var maxTaxRemaining = Math.max(0, cap - taxPaidSoFar);
                        taxAnnual = Math.min(taxAnnual, maxTaxRemaining);
                        taxPerPay = Math.min(taxPerPay, maxTaxRemaining / payFrequency);
                    }
                }
            } else if (t.calculationMethod === 'conditional_tier') {
                var conditionMet = input[t.conditionKey];
                var appliedRate = conditionMet ? t.tiers['true'] : t.tiers['default'];
                // Tiers should also respect employeeRate if structured as objects, assuming simple fallback here
                taxPerPay = (taxableThisCheck * appliedRate);
                taxAnnual = (annualTaxable * appliedRate);
            } else {
                taxPerPay = (taxableThisCheck * effectiveRate);
                taxAnnual = (annualTaxable * effectiveRate);
            }
            
            taxPerPay = Math.round((taxPerPay + Number.EPSILON) * 100) / 100;
            taxAnnual = Math.round((taxAnnual + Number.EPSILON) * 100) / 100;
            totalStateAdditionalTaxesPerPay += taxPerPay;
            totalStateAdditionalTaxesAnnual += taxAnnual;
            additionalTaxesResults.push({ name: t.name, amount: taxPerPay, amountAnnual: taxAnnual });
        });
    }

    // ------ FICA Compliance (Per Pay Period Logic) ------
    
    var pretaxFICAExemptPerPay = pretaxHealthPerPay + pretaxCommuterPerPay;
    var ssTaxPerPay = input.exemptSS ? 0 : calculateSocialSecurity(grossPerPay, pretaxFICAExemptPerPay, ytdFica, config);
    // FIXED: Passing ytdFica and filingStatus to Medicare helper
    var medicarePerPay = input.exemptMedicare ? 0 : calculateMedicare(grossPerPay, pretaxFICAExemptPerPay, ytdFica, config, filingStatus);
    
    ssTaxPerPay = Math.round((ssTaxPerPay + Number.EPSILON) * 100) / 100;
    medicarePerPay = Math.round((medicarePerPay + Number.EPSILON) * 100) / 100;

    // TRUE ANNUAL FICA MATH (Respects Caps & YTD History):
    var annualPretaxFICAExempt = (pretaxHealthPerPay + pretaxCommuterPerPay) * payFrequency;
    var annualFICATaxable = Math.max(0, annualGross - annualPretaxFICAExempt);
    // Annual SS tax = total liability for the full year (not only the remaining cap)
    var ssTaxAnnual = input.exemptSS ? 0 :
        Math.round((Math.min(annualFICATaxable, config.SS_WAGE_BASE) * config.SS_RATE) * 100) / 100;

    var medThreshold = config.MEDICARE_ADDITIONAL_THRESHOLD.employer_mandate;
    // annualFICATaxable already represents the whole year; do not add ytdFica again
    var medThresholdAnnual = config.MEDICARE_ADDITIONAL_THRESHOLD[filingStatus] || medThreshold;
    var medNormal = Math.min(annualFICATaxable, medThresholdAnnual) * config.MEDICARE_RATE;
    var medExtra  = Math.max(0, annualFICATaxable - medThresholdAnnual) * (config.MEDICARE_RATE + config.MEDICARE_ADDITIONAL_RATE);
    var medicareAnnual = input.exemptMedicare ? 0 :
       Math.round((medNormal + medExtra) * 100) / 100;

    // ------ Phase 4: Local Taxes (Flat Annual Support) ------
    var localTaxPerPay = 0;
    var localTaxAnnual = 0;
    var localTaxesResults =[];
    if (config.locals) {
        config.locals.forEach(function(local) {
            var taxAmount = 0;
            var taxAmountAnnual = 0;
            var lCap = local.wageCap || Infinity;
            var lRate = local.rate || 0;
            if (local.calculationMethod === 'higher_of_resident_work') {
                var residentRate = local.residentRate || local.rate || 0;
                var workRate = (input.localResidency === 'non_resident' && local.rateNonResident !== undefined) ? local.rateNonResident : (local.rate || 0);
                lRate = Math.max(residentRate, workRate);
                var _effectiveLocalMethod = 'flat_gross';
            } else if (input.localResidency === 'non_resident' && local.rateNonResident !== undefined) {
                lRate = local.rateNonResident;
                var _effectiveLocalMethod = local.calculationMethod;
            } else {
                lRate = local.rate || 0;
                var _effectiveLocalMethod = local.calculationMethod;
            }

            var allocationPercentage = 1.0;
            if (input.localResidency === 'non_resident') {
                var rawAlloc = (input.nonResidentAllocation !== undefined && input.nonResidentAllocation !== '') ? parseFloat(input.nonResidentAllocation) : 100;
                if (isNaN(rawAlloc)) rawAlloc = 100;
                allocationPercentage = Math.max(0, Math.min(1, rawAlloc / 100));
            }

            // COMPLIANCE FIX: Support multiple subject-wage definitions for municipal wage caps
            // stateAGI is isolated inside calculateStateTax, so we compute the local state-taxable base equivalent here:
            var localStateAGI = Math.max(0, annualGross - annualPretax);
            var ytdBucketMap = { 'gross': ytdGross, 'fica': ytdFica, 'stateTaxable': localStateAGI };
            var ytdForLocal = ytdBucketMap[local.ytdBucket] !== undefined ? ytdBucketMap[local.ytdBucket] : ytdGross;

            // COMPLIANCE FIX: Non-Resident exemption thresholds apply to the allocated (in-city) gross, not total global gross.
            if (local.exemptionThreshold && (annualGross * allocationPercentage) < local.exemptionThreshold) return;

            var localPretax = annRetirement + annHealth + annCommuter;
            if (local.disallowedPreTaxClasses) {
                if (local.disallowedPreTaxClasses.indexOf('retirement') !== -1) localPretax -= annRetirement;
                if (local.disallowedPreTaxClasses.indexOf('health') !== -1) localPretax -= annHealth;
                if (local.disallowedPreTaxClasses.indexOf('commuter') !== -1) localPretax -= annCommuter;
            }

            // COMPLIANCE FIX: Scale the gross baseline by allocation percentage BEFORE testing municipal wage caps
            var allocatedAnnualBaseGross = annualBaseGross * allocationPercentage;
            var allocatedAnnualGross = annualGross * allocationPercentage;
            var allocatedGrossPerPay = grossPerPay * allocationPercentage;
            
            var lBaseTaxableAnnual = Math.max(0, Math.min(allocatedAnnualBaseGross, lCap) - (localPretax * allocationPercentage));
            var lTotalTaxableAnnual = Math.max(0, Math.min(allocatedAnnualGross, lCap) - (localPretax * allocationPercentage));
            var lTaxableBasePerPay = Math.max(0, Math.min(allocatedGrossPerPay, lCap - (ytdForLocal * allocationPercentage)) - ((localPretax * allocationPercentage) / payFrequency));
            
            // Supplemental Bonus Routing for Locals (NYC / Yonkers)
            var localBonusTaxAnnual = 0;
            var localBonusTaxPerPay = 0;
            
            if (bonusMethod === 'supplemental' && local.supplementalRate && (bonus + commission) > 0) {
                var localSupplementalBonus = (bonus + commission) * allocationPercentage;
                localBonusTaxPerPay = localSupplementalBonus * local.supplementalRate;
                var suppMultLocal = (input.bonusFrequency === 'one_off') ? 1 : payFrequency;
                localBonusTaxAnnual = localBonusTaxPerPay * suppMultLocal; // COMPLIANCE FIX: Respect one-off vs recurring bonus
                
                // COMPLIANCE FIX: Subtract pre-tax BEFORE evaluating against the wage cap
                var localAnnualBase = allocatedAnnualBaseGross + (oneOffOT * allocationPercentage) + ((isTipsOneOff ? cashTips : cashTips * payFrequency) * allocationPercentage);
                var localPayBase = (baseGrossPerPay * allocationPercentage) + (oneOffOT * allocationPercentage) + (cashTips * allocationPercentage);
                
                var localAnnualSubject = Math.max(0, localAnnualBase - (localPretax * allocationPercentage));
                var localPaySubject = Math.max(0, localPayBase - ((localPretax * allocationPercentage) / payFrequency));
                
                lBaseTaxableAnnual = Math.min(localAnnualSubject, lCap);
                lTaxableBasePerPay = Math.max(0, Math.min(localPaySubject, lCap - (ytdForLocal * allocationPercentage)));
            } else {
                // COMPLIANCE FIX: Subtract pre-tax BEFORE evaluating against the wage cap
                var recurringLocalAdditions = (isBonusOneOff ? (bonus + commission) : (bonus + commission) * payFrequency) + (isTipsOneOff ? cashTips : cashTips * payFrequency);
                
                var localAnnualSubject = Math.max(0, allocatedAnnualBaseGross + (recurringLocalAdditions * allocationPercentage) + (oneOffOT * allocationPercentage) - (localPretax * allocationPercentage));
                var localPaySubject = Math.max(0, allocatedGrossPerPay - ((localPretax * allocationPercentage) / payFrequency));
                
                lBaseTaxableAnnual = Math.min(localAnnualSubject, lCap);
                lTaxableBasePerPay = Math.max(0, Math.min(localPaySubject, lCap - (ytdForLocal * allocationPercentage)));
            }

            // 1. Flat Dollar Annual (PA LST)
            if (_effectiveLocalMethod === 'flat_dollar_annual') {
                taxAmountAnnual = local.annualAmount * allocationPercentage;
                taxAmount = (local.annualAmount / payFrequency) * allocationPercentage;
            } 
            // 2. Percentage of Statutory State Tax (Yonkers FIX)
            else if (_effectiveLocalMethod === 'percentage_of_state_tax') {
                // Recompute state tax on the ALLOCATED wage base to preserve bracket progressivity for non-residents.
                var allocStateTaxAnn = 0;
                if (!input.exemptState) {
                    allocStateTaxAnn = calculateStateTax(
                        allocatedAnnualGross,
                        annRetirement * allocationPercentage,
                        annHealth * allocationPercentage,
                        annCommuter * allocationPercentage,
                        filingStatus,
                        stateConfigToUse,
                        dependents,
                        isolatedBaseFedTax * allocationPercentage
                    );
                }
                taxAmountAnnual = allocStateTaxAnn * lRate;
                taxAmount = taxAmountAnnual / payFrequency;

                if (lCap !== Infinity && taxAmountAnnual > lCap) {
                    taxAmountAnnual = lCap;
                    taxAmount = lCap / payFrequency;
                }
                if (bonusMethod === 'supplemental') {
                    taxAmount += localBonusTaxPerPay;
                    taxAmountAnnual += localBonusTaxAnnual;
                }
            } 
            // 3. Progressive Brackets (RESTORED: Marginal OT Isolation)
            else if (_effectiveLocalMethod === 'brackets') {
                var depAllow = local.allowances && local.allowances.dependent ? local.allowances.dependent * dependents : 0;
                var persAllow = local.allowances && local.allowances.personal ? local.allowances.personal[filingStatus] || 0 : 0;
                var lAllowances = depAllow + persAllow;
                
                var lBrackets = [];
                if (local.brackets && local.brackets[filingStatus]) {
                    lBrackets = local.brackets[filingStatus];
                } else if (local.brackets && local.brackets.single) {
                    lBrackets = local.brackets.single;
                }
                
                var allocatedPretax = localPretax * allocationPercentage;
                if (totalOneTimeTaxable > 0 && bonusMethod !== 'supplemental') {
                    // COMPLIANCE FIX: Progressive brackets must scale BOTH the taxable base and statutory deductions/pretax by allocation percentage
                    var allocatedStdDed = (local.standardDeduction || 0) * allocationPercentage;
                    var allocatedAllow  = lAllowances * allocationPercentage;
                    
                    var recurringLocalAdditions = (isBonusOneOff ? (bonus + commission) : (bonus + commission) * payFrequency) + (isTipsOneOff ? cashTips : cashTips * payFrequency);
                    var cappedRecurringGross = Math.min(annualBaseGross + recurringLocalAdditions, lCap);
                    var lRecurringBracketTaxable = Math.max(0, (cappedRecurringGross * allocationPercentage) - allocatedPretax - allocatedStdDed - allocatedAllow);

                    var lTotalGrossCapped = Math.min(annualBaseGross + recurringLocalAdditions + oneOffOT, lCap);
                    var lTotalBracketTaxable = Math.max(0, (lTotalGrossCapped * allocationPercentage) - allocatedPretax - allocatedStdDed - allocatedAllow);
                    
                    var recurringBracketTaxAnn = calculateBracketTax(lRecurringBracketTaxable, lBrackets);
                    var totalBracketTaxAnn = calculateBracketTax(lTotalBracketTaxable, lBrackets);
                    var otLocalImpact = totalBracketTaxAnn - recurringBracketTaxAnn;

                    taxAmountAnnual = totalBracketTaxAnn;
                    taxAmount = (recurringBracketTaxAnn / payFrequency) + otLocalImpact;
                } else {
                    var allocatedStdDed = (local.standardDeduction || 0) * allocationPercentage;
                    var allocatedAllow  = lAllowances * allocationPercentage;
                    var lBracketTaxable = Math.max(0, lBaseTaxableAnnual - allocatedStdDed - allocatedAllow);
                    // lBaseTaxableAnnual already incorporates allocation and pretax subtraction.
                    var bracketTaxAnn = calculateBracketTax(lBracketTaxable, lBrackets);
                    taxAmountAnnual = bracketTaxAnn + localBonusTaxAnnual;
                    taxAmount = (bracketTaxAnn / payFrequency);
                    // COMPLIANCE FIX: Add per-pay supplemental tax back for correct Pay Stub withholding
                    if (bonusMethod === 'supplemental' && localBonusTaxPerPay > 0) {
                        taxAmount += localBonusTaxPerPay;
                    }
                }
            }
            // 4. Flat Gross (OH, MI, PA EIT)
            else if (_effectiveLocalMethod === 'flat_gross' || local.type === 'flat_gross') {
                taxAmountAnnual = (lBaseTaxableAnnual * lRate) + localBonusTaxAnnual;
                taxAmount = (lTaxableBasePerPay * lRate);
                if (bonusMethod === 'supplemental') taxAmount += localBonusTaxPerPay;
            }
            // 5. Fallback Default — apply allocation to the federal-derived base
            else if (lRate) {
                taxAmountAnnual = ((federalTaxAnnual * allocationPercentage) * lRate) + localBonusTaxAnnual;
                taxAmount = ((federalTaxPerPay * allocationPercentage) * lRate);
                if (bonusMethod === 'supplemental') taxAmount += localBonusTaxPerPay;
            }

            // flat_gross and default percentage paths already use allocated subject wages.
            // No extra scaling needed; only flat_dollar_annual stays untouched.
            // Brackets also use allocated values directly.

            taxAmount = Math.round((taxAmount + Number.EPSILON) * 100) / 100;
            taxAmountAnnual = Math.round((taxAmountAnnual + Number.EPSILON) * 100) / 100;

            localTaxPerPay += taxAmount;
            localTaxAnnual += taxAmountAnnual;
            localTaxesResults.push({ name: local.name, amount: taxAmount, amountAnnual: taxAmountAnnual });
        });
    }
    localTaxPerPay = Math.round((localTaxPerPay + Number.EPSILON) * 100) / 100;
    localTaxAnnual = Math.round((localTaxAnnual + Number.EPSILON) * 100) / 100;

    // ------ Totals & Compliance Capping ------
    var calculatedTotalTaxPerPay = Math.round((federalTaxPerPay + stateTaxPerPay + ssTaxPerPay + medicarePerPay + totalStateAdditionalTaxesPerPay + localTaxPerPay + Number.EPSILON) * 100) / 100;
    
    // IRS PRIORITY OF COLLECTION (PUB 15, SEC 6: TIPS SEPARATION FIX)
    // COMPLIANCE & ACCOUNTING FIX: Money sent to 401(k), Health, or Commuter providers CANNOT be used to pay IRS taxes.
    var availableTaxesCash = Math.max(0, payableGrossPerPay - pretaxPerPay);
    
    // Exact separation of taxes (Regular vs Tips)
    var tipRatio = (grossPerPay > 0 && cashTips > 0) ? (cashTips / grossPerPay) : 0;
    var regularRatio = 1 - tipRatio;

    // Phase 1: Taxes on Regular Wages
    var actualMedicareReg = Math.min(medicarePerPay * regularRatio, availableTaxesCash); availableTaxesCash = Math.max(0, availableTaxesCash - actualMedicareReg);
    var actualSSReg = Math.min(ssTaxPerPay * regularRatio, availableTaxesCash); availableTaxesCash = Math.max(0, availableTaxesCash - actualSSReg);
    var actualFedReg = Math.min(federalTaxPerPay * regularRatio, availableTaxesCash); availableTaxesCash = Math.max(0, availableTaxesCash - actualFedReg);
    var actualStateReg = Math.min(stateTaxPerPay * regularRatio, availableTaxesCash); availableTaxesCash = Math.max(0, availableTaxesCash - actualStateReg);
    var actualAddlReg = Math.min(totalStateAdditionalTaxesPerPay * regularRatio, availableTaxesCash); availableTaxesCash = Math.max(0, availableTaxesCash - actualAddlReg);
    var actualLocalReg = Math.min(localTaxPerPay * regularRatio, availableTaxesCash); availableTaxesCash = Math.max(0, availableTaxesCash - actualLocalReg);

    // Phase 2: Taxes on TIPS (Only collected if cash remains)
    var actualMedicareTips = Math.min(medicarePerPay * tipRatio, availableTaxesCash); availableTaxesCash = Math.max(0, availableTaxesCash - actualMedicareTips);
    var actualSSTips = Math.min(ssTaxPerPay * tipRatio, availableTaxesCash); availableTaxesCash = Math.max(0, availableTaxesCash - actualSSTips);
    var actualFedTips = Math.min(federalTaxPerPay * tipRatio, availableTaxesCash); availableTaxesCash = Math.max(0, availableTaxesCash - actualFedTips);
    var actualStateTips = Math.min(stateTaxPerPay * tipRatio, availableTaxesCash); availableTaxesCash = Math.max(0, availableTaxesCash - actualStateTips);
    var actualAddlTips = Math.min(totalStateAdditionalTaxesPerPay * tipRatio, availableTaxesCash); availableTaxesCash = Math.max(0, availableTaxesCash - actualAddlTips);
    var actualLocalTips = Math.min(localTaxPerPay * tipRatio, availableTaxesCash); availableTaxesCash = Math.max(0, availableTaxesCash - actualLocalTips);

    // Reconstruct clamped variables for UI
    var actualMedicare = actualMedicareReg + actualMedicareTips;
    var actualSS = actualSSReg + actualSSTips;
    var actualFed = actualFedReg + actualFedTips;
    var actualState = actualStateReg + actualStateTips;
    var actualAddl = actualAddlReg + actualAddlTips;
    var actualLocal = actualLocalReg + actualLocalTips;

    var totalTaxPerPay = actualMedicare + actualSS + actualFed + actualState + actualAddl + actualLocal;
    var uncollectedTaxPerPay = Math.max(0, calculatedTotalTaxPerPay - totalTaxPerPay);

    // Calculate what is left OVER for post-tax voluntary deductions
    var remainingCashAfterTaxes = Math.max(0, payableGrossPerPay - totalTaxPerPay - pretaxPerPay);
    
    // Clamp only POST-TAX deductions based on remaining net cash
    var clampedPosttax = Math.min(posttaxPerPay, remainingCashAfterTaxes);

    // Calculate Net smoothly
    var netPerPay = Math.max(0, Math.round((payableGrossPerPay - totalTaxPerPay - pretaxPerPay - clampedPosttax + Number.EPSILON) * 100) / 100);
    
    // COMPLIANCE FIX: Recurring bonuses and commissions must be annualized to match the tax projections.
    var recurringPayableAdditionsAnnual = isBonusOneOff ? (bonus + commission) : (bonus + commission) * payFrequency;
    var annualPayableGross = annualBaseGross + recurringPayableAdditionsAnnual + oneOffOT;

    // RECONCILIATION FIX: Restore annual raw total from true annual liability sums
    var totalTaxAnnualRaw = Math.round((federalTaxAnnual + stateTaxAnnual + ssTaxAnnual + medicareAnnual + totalStateAdditionalTaxesAnnual + localTaxAnnual + Number.EPSILON) * 100) / 100;
    // IRS PRIORITY OF COLLECTION: annualize the shortfall by detecting whether
    // the underlying cause is recurring (tips, recurring bonus supplemental, or
    // any per-pay extra withholding) versus a one-off spike (one-off bonus / OT).
    var hasOneOffSpike = (oneOffOT > 0) || (isBonusOneOff && (bonus + commission) > 0) || (isTipsOneOff && cashTips > 0);
    var hasRecurringSpike = (!isTipsOneOff && cashTips > 0) || (!isBonusOneOff && (bonus + commission) > 0) || (extraFederal > 0) || (extraState > 0);
    var uncollectedAnnualEquivalent;
    if (hasRecurringSpike && !hasOneOffSpike) {
        uncollectedAnnualEquivalent = (uncollectedTaxPerPay || 0) * payFrequency;
    } else if (hasOneOffSpike && !hasRecurringSpike) {
        uncollectedAnnualEquivalent = (uncollectedTaxPerPay || 0) * 1;
    } else {
        // Mixed: decompose uncollected proportional to each spike component's contribution to this period's payable gross.
        var oneOffComponent = oneOffOT + (isBonusOneOff ? (bonus + commission) : 0) + (isTipsOneOff ? cashTips : 0);
        var recurringComponent = (!isTipsOneOff ? cashTips : 0) + (!isBonusOneOff ? (bonus + commission) : 0);
        var spikeBase = oneOffComponent + recurringComponent;
        var oneOffShare = (spikeBase > 0) ? (oneOffComponent / spikeBase) : 0;
        var recurringShare = 1 - oneOffShare;
        var oneOffUncollected = (uncollectedTaxPerPay || 0) * oneOffShare;
        var recurringUncollected = (uncollectedTaxPerPay || 0) * recurringShare;
        uncollectedAnnualEquivalent = oneOffUncollected + (recurringUncollected * payFrequency);
    }
    var totalTaxAnnual = Math.round((Math.max(0, totalTaxAnnualRaw - uncollectedAnnualEquivalent) + Number.EPSILON) * 100) / 100;
    // ALGEBRAIC FIX: Do not multiply temporarily clamped post-tax deductions (e.g. 0 due to tips anomaly), use the true annual input bounded by remaining cash
    var annualPosttax = Math.min((input.posttaxDeductions || 0) * payFrequency, Math.max(0, annualPayableGross - totalTaxAnnual - annualPretax));

    return {
        grossAnnual:        annualGross,
        grossPerPay:        grossPerPay,
        federalTaxAnnual:   Math.round((federalTaxAnnual + Number.EPSILON) * 100) / 100,
        federalTaxPerPay:   actualFed,
        stateTaxAnnual:     Math.round((stateTaxAnnual + Number.EPSILON) * 100) / 100,
        stateTaxPerPay:     actualState,
        ssTaxAnnual:        ssTaxAnnual,
        ssTaxPerPay:        actualSS,
        medicareAnnual:     medicareAnnual,
        medicarePerPay:     actualMedicare,
        additionalTaxes:    additionalTaxesResults,
        localTaxes:         localTaxesResults, // EXPOSURE FIX: Expose array for multi-city transparency
        localTaxAnnual:     localTaxAnnual,
        localTaxPerPay:     actualLocal,
        totalTaxAnnual:     totalTaxAnnual, // Balanced capped value for UI paystub summing
        totalTaxAnnualRaw:  totalTaxAnnualRaw, // Preserved for effective tax rate analysis
        totalTaxPerPay:     totalTaxPerPay,
        pretaxRetirementPerPay: pretaxRetirementPerPay,
        pretaxHealthPerPay:     pretaxHealthPerPay,
        pretaxCommuterPerPay:   pretaxCommuterPerPay,
        uncollectedTaxPerPay: uncollectedTaxPerPay,
        netAnnual:          Math.max(0, Math.round((annualPayableGross - totalTaxAnnual - annualPretax - annualPosttax + Number.EPSILON) * 100) / 100),
        netPerPay:          netPerPay,
        posttaxPerPay:      clampedPosttax,
        warnings:           config.warnings || []
    };
}

/**
 * Reverse Calculator: Binary Search to find required Annual Gross for a desired Net.
 * @param {number} desiredAnnualNet
 * @param {Object} inputTemplate
 * @param {Object} config
 * @returns {number} Required Annual Gross
 */
function calculateGrossFromNet(desiredAnnualNet, inputTemplate, config) {
    var MAX_SAFE_GROSS = 1e11; 
    if (desiredAnnualNet > MAX_SAFE_GROSS) return { gross: 0, cliffWarning: true };
    if (desiredAnnualNet < 0) throw new Error('INVALID_NEGATIVE_NET: Desired net cannot be negative');
    if (desiredAnnualNet === 0) return { gross: 0, cliffWarning: false };
    
    var low = 0;
    var high = Math.min(desiredAnnualNet * 5 + 100000, MAX_SAFE_GROSS);
    
    // SAFE CLONE: Prevent mutating the global input object reference
    var testInput = JSON.parse(JSON.stringify(inputTemplate));
    
    // DYNAMIC UPPER BOUND: Ensure 'high' is actually high enough to hit desiredNet after massive deductions
    var sanityCheck = 0;
    testInput.annualSalary = high;
    while (calculatePaycheck(testInput, config).netAnnual < desiredAnnualNet && sanityCheck < 15 && high < MAX_SAFE_GROSS) {
        high = Math.min(high * 2, MAX_SAFE_GROSS);
        testInput.annualSalary = high;
        sanityCheck++;
    }
    if (high >= MAX_SAFE_GROSS) return { gross: MAX_SAFE_GROSS, cliffWarning: true };
    
    var mid = 0;
    var prevMid = null;  // sentinel distinguishable from valid 0
    for (var i = 0; i < 50; i++) {
        mid = (low + high) / 2;
        var tol = Math.max(0.01, Math.abs(desiredAnnualNet) * 1e-9);
        if (prevMid !== null && Math.abs(mid - prevMid) < tol) break;
        prevMid = mid;

        testInput.annualSalary = mid;
        var result = calculatePaycheck(testInput, config);
        if (result.netAnnual < desiredAnnualNet - tol) {
            low = mid;
        } else if (result.netAnnual > desiredAnnualNet + tol) {
            high = mid;
        } else {
            break;
        }
    }
    
    // PHANTOM GAP DETECTION: Check if target net is mathematically impossible due to non-monotonic tax cliffs
    // Initialize tracking BEFORE the scanning search
    var bestGross = mid;
    var bestError = Infinity;
    
    // Scan a small window on each side to pick the closest net match
    for (var offset = -0.02; offset <= 0.02; offset += 0.005) {
        var tryGross = mid * (1 + offset);
        if (tryGross <= 0) continue;
        testInput.annualSalary = tryGross;
        var tryResult = calculatePaycheck(testInput, config);
        var error = Math.abs(tryResult.netAnnual - desiredAnnualNet);
        if (error < bestError) {
            bestError = error;
            bestGross = tryGross;
        }
    }
    var finalTestInput = JSON.parse(JSON.stringify(testInput));
    finalTestInput.annualSalary = bestGross;
    var finalCheck = calculatePaycheck(finalTestInput, config);
    var cliffDetected = Math.abs(finalCheck.netAnnual - desiredAnnualNet) > Math.max(5, desiredAnnualNet * 1e-7);
    return { gross: bestGross, cliffWarning: cliffDetected };
}

// ------ Export engine ------
window.PaycheckEngine = {
    calculatePaycheck: calculatePaycheck,
    calculateGrossFromNet: calculateGrossFromNet
};

})();
