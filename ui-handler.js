// ===================================================================
//  UI HANDLER — Bridge between template.html and PaycheckEngine
//  NO tax calculations here. ONLY DOM ↔ Engine wiring.
//  Reads config from window.CURRENT_STATE_CONFIG (injected by plugin).
// ===================================================================

(function () {
'use strict';

    var _homeStateConfigCache = {};
    function _loadHomeStateConfig(slug, pluginUrl, callback) {
        if (!slug) { callback(null); return; }
        if (_homeStateConfigCache[slug] !== undefined) { callback(_homeStateConfigCache[slug]); return; }
        fetch(pluginUrl + 'states/' + encodeURIComponent(slug) + '.json', { credentials: 'same-origin' })
            .then(function(r){ return r.ok ? r.json() : null; })
            .then(function(d){ _homeStateConfigCache[slug] = (d && d.state) ? d.state : null; callback(_homeStateConfigCache[slug]); })
            .catch(function(){ _homeStateConfigCache[slug] = null; callback(null); });
    }

function escHTML(s) {
    if (!s) return "";
    var div = document.createElement('div');
    div.appendChild(document.createTextNode(s));
    return div.innerHTML;
}

function escAttr(s) {
    if (s === null || s === undefined) return "";
    return String(s)
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/`/g, '&#96;')
        .replace(/=/g, '&#61;');
}

// ---- Helpers ----
function $(id) { return document.getElementById(id); }

function showCalcAlert(msg, isWarning) {
    var el = document.getElementById('calcAlert');
    if (!el) return;
    el.textContent = msg;
    el.style.display = 'block';
    el.style.backgroundColor = isWarning ? '#fff3cd' : '#fee2e2';
    el.style.color = isWarning ? '#856404' : '#991b1b';
    el.style.borderColor = isWarning ? '#ffeeba' : '#ef4444';
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function getConfig() {
    var wrapper = $('calculatorRoot');
    if (wrapper && wrapper.hasAttribute('data-config')) {
        try {
            var rawData = wrapper.getAttribute('data-config');
            // Safely decode UTF-8 base64
            var binaryString = atob(rawData);
            var bytes = new Uint8Array(binaryString.length);
            for (var i = 0; i < binaryString.length; i++) {
                bytes[i] = binaryString.charCodeAt(i);
            }
            return JSON.parse(new TextDecoder('utf-8').decode(bytes));
        } catch (e) {
            console.error("Paycheck Calc Error: Failed to parse state config.", e);
            return null;
        }
    }
    return null;
}

function formatCurrency(amount) {
    return '$' + amount.toLocaleString('en-US', {
        minimumFractionDigits: 2, maximumFractionDigits: 2
    });
}

function formatPercentage(rate) {
    return (rate * 100).toFixed(2) + '%';
}

function getVal(id) {
    var el = $(id); 
    if (!el) return 0;
    var val = el.value.replace(/[^0-9.]/g, ''); // Strip $ and commas
    return parseFloat(val) || 0;
}

function getStr(id) {
    var el = $(id); return el ? el.value : '';
}

function formatInputAsCurrency(e) {
    var el = e.target;
    var cursor = el.selectionStart;
    var originalValue = el.value;
    
    // Prevent formatting if we have a trailing dot, and strip malformed multiple dots (active typing or pasting)
    if (originalValue.indexOf('.') !== originalValue.lastIndexOf('.')) {
        el.value = originalValue.substring(0, originalValue.lastIndexOf('.'));
        return;
    }
    if (originalValue.endsWith('.')) return;

    var cleanValue = originalValue.replace(/[^0-9.]/g, '');
    if (cleanValue === '') { el.value = ''; return; }
    
    var parts = cleanValue.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    var newValue = parts.join('.');
    
    if (newValue !== originalValue) {
        var commaCountBefore = (originalValue.substring(0, cursor).match(/,/g) || []).length;
        el.value = newValue;
        var commaCountAfter = (newValue.substring(0, cursor).match(/,/g) || []).length;
        var newCursor = cursor + (commaCountAfter - commaCountBefore);
        el.setSelectionRange(newCursor, newCursor);
    }
}

// ---- Mode toggle (Annual / Hourly) ----
var currentMode = 'annual';
var pieChartInstance = null;
var barChartInstance = null;
var lineChartInstance = null;
var lastCalcInput = null; // Cache to prevent stale DOM reads

// Mode switching logic moved to unified setMode function below.

// ---- Deduction rows ----
function addDeductionRow(containerId) {
    var container = $(containerId);
    if (!container) return;
    var row = document.createElement('div');
    row.className = 'deduction-row';

    var nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.placeholder = 'Description';
    nameInput.className = 'deduction-name';

    var amtInput = document.createElement('input');
    amtInput.type = 'number';
    amtInput.placeholder = '0';
    amtInput.min = '0';
    amtInput.step = '10';
    amtInput.className = 'deduction-amount';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-remove';
    btn.textContent = '×';

    row.appendChild(nameInput);
    row.appendChild(amtInput);
    row.appendChild(btn);
    container.appendChild(row);
}

function removeDeductionRow(btn) {
    var row = btn.closest('.deduction-row');
    if (row && row.parentElement.children.length > 1) {
        row.remove();
    }
}

function sumDeductions(containerId) {
    var container = $(containerId);
    if (!container) return 0;
    var total = 0;
    var amounts = container.querySelectorAll('.deduction-amount');
    for (var i = 0; i < amounts.length; i++) {
        total += Math.max(0, parseFloat(amounts[i].value) || 0); // Block negative UI inputs
    }
    return total;
}

function getDeductionList(containerId) {
    var container = $(containerId);
    if (!container) return [];
    var list = [];
    var rows = container.querySelectorAll('.deduction-row');
    for (var i = 0; i < rows.length; i++) {
        var name = rows[i].querySelector('.deduction-name').value.trim() || 'Post-tax Deduction';
        var amt  = parseFloat(rows[i].querySelector('.deduction-amount').value) || 0;
        if (amt > 0) list.push({ name: name, amount: amt });
    }
    return list;
}

// ---- Advanced options toggle ----
function toggleAdvancedOptions() {
    var toggle = $('advancedToggle');
    var options = $('advancedOptions');
    toggle.classList.toggle('open');
    options.classList.toggle('open');
}

// ---- Gather input from DOM ----
function gatherInput() {
    var payFrequency = parseInt(getStr('payFrequency')) || 26;
    var annualSalary = 0;
    var hourlyWage = 0;

    if (currentMode === 'annual') {
        annualSalary = getVal('annualSalary');
    } else if (currentMode === 'hourly') {
        hourlyWage = getVal('hourlyWage');
        var hoursPerWeek = getVal('hoursPerWeek') || 40;
        var overtimeHours = getVal('overtimeHours');
        var overtimeRate = getVal('overtimeRate') || 1.5;
        var doubleTimeHours = getVal('doubleTimeHours') || 0;
        var otFreq = getStr('overtimeFrequency') || 'every_paycheck';

        var weeklyRegular = hourlyWage * hoursPerWeek;
        var flsaAbsorbedAdditions = false;
        var gatherConfig = getConfig();
        if (otFreq === 'every_paycheck') {
            // Convert per-pay bonuses to weekly for accurate FLSA blended rate
            var weeksPerPay = 52 / payFrequency;
            var weeklyCommission = (getVal('commissionAmount') + getVal('bonusAmount')) / weeksPerPay;
            
            // FLSA Blended Regular Rate Law (29 CFR 778)
            var totalHoursWorked = hoursPerWeek + overtimeHours + doubleTimeHours;
            // COMPLIANCE FIX: FLSA numerator must include straight-time for ALL hours worked
            var totalStraightTimePay = (hourlyWage * totalHoursWorked) + weeklyCommission;
            var regularRateOfPay = totalHoursWorked > 0 ? (totalStraightTimePay / totalHoursWorked) : hourlyWage;
            
            // ALGEBRAIC FIX: Prevent double-counting commission multiplier on OT premium. 
            // If commission exists, FLSA demands straight wages + strict 0.5x blended premium.
            var weeklyStraight = (hourlyWage * totalHoursWorked) + weeklyCommission; 
            var weeklyOTPremium = 0;
            var weeklyDTPremium = 0;

            if (weeklyCommission > 0) {
                flsaAbsorbedAdditions = true;
                var otMult = (gatherConfig && gatherConfig.state && typeof gatherConfig.state.overtimeMultiplier === 'number') ? gatherConfig.state.overtimeMultiplier : 1.5;
                var dtMult = (gatherConfig && gatherConfig.state && typeof gatherConfig.state.doubleTimeMultiplier === 'number') ? gatherConfig.state.doubleTimeMultiplier : 2.0;
                weeklyOTPremium = regularRateOfPay * (otMult - 1) * overtimeHours;
                weeklyDTPremium = regularRateOfPay * (dtMult - 1) * doubleTimeHours;
            } else {
                var otMult = (gatherConfig && gatherConfig.state && typeof gatherConfig.state.overtimeMultiplier === 'number') ? gatherConfig.state.overtimeMultiplier : (overtimeRate || 1.5);
                var dtMult = (gatherConfig && gatherConfig.state && typeof gatherConfig.state.doubleTimeMultiplier === 'number') ? gatherConfig.state.doubleTimeMultiplier : 2.0;
                weeklyOTPremium = hourlyWage * (otMult - 1) * overtimeHours;
                weeklyDTPremium = hourlyWage * (dtMult - 1) * doubleTimeHours;
            }

            annualSalary = (weeklyStraight + weeklyOTPremium + weeklyDTPremium) * 52;
        } else {
            annualSalary = weeklyRegular * 52;
        }
    } else if (currentMode === 'reverse') {
        annualSalary = 0;
    }

    // Gather YTD amounts for state additional taxes from advanced fields
    var ytdAdditional = {};
    var config = getConfig();
    if (config && config.state && config.state.additionalTaxes) {
        config.state.additionalTaxes.forEach(function(t) {
            var el = document.getElementById('ytd_' + t.name);
            if (el) {
                var val = parseFloat(el.value) || 0;
                if (val > 0) ytdAdditional[t.name] = val;
            }
        });
    }
    var homeStateSlug = document.getElementById('homeState') ? document.getElementById('homeState').value : '';
    var homeStateConfig = null;
    if (homeStateSlug) {
        // Fetch the home state JSON from the server
        // We use a synchronous XMLHttpRequest in the calculate() wrapper for simplicity,
        // but the actual fetch is triggered in calculate(). Store the slug for now.
    }

    return {
        annualSalary:      annualSalary,
        hourlyWage:        hourlyWage,
        hoursPerWeek:      getVal('hoursPerWeek'),
        overtimeHours:     getVal('overtimeHours'),
        overtimeRate:      getVal('overtimeRate'),
        payFrequency:      payFrequency,
        bonus:             flsaAbsorbedAdditions ? 0 : getVal('bonusAmount'),
        bonusTaxMethod:    getStr('bonusTaxMethod') || 'aggregate',
        bonusFrequency:    getStr('bonusFrequency') || 'recurring',
        commission:        flsaAbsorbedAdditions ? 0 : getVal('commissionAmount'),
        filingStatus:      getStr('filingStatus') || 'single',
        pretaxRetirement:  getVal('pretaxRetirement'),
        pretaxHealth:      getVal('pretaxHealth'),
        pretaxCommuter:    getVal('pretaxCommuter'),
        cashTips:          getVal('cashTips'),
        cashTipsFrequency: getStr('cashTipsFrequency') || 'recurring',
        doubleTimeHours:   getVal('doubleTimeHours'),
        overtimeFrequency: getStr('overtimeFrequency') || 'every_paycheck',
        w4OtherIncomeAnnual: getVal('w4OtherIncomeAnnual'),
        w4DeductionsAnnual: getVal('w4DeductionsAnnual'), // IRS Step 4(b)
        // STRICT UI TYPE COERCION FIX: If left blank, default to 100 to prevent local tax zero-out
        nonResidentAllocation: getStr('nonResidentAllocation') !== '' ? getVal('nonResidentAllocation') : 100,
        employerSizeOver25: $('employerSizeOver25') ? $('employerSizeOver25').checked : false,
        
        // COMPLIANCE FIX: FLSA Blended Rate applies to One-Off OT as well if commissions/bonuses are present.
        oneOffOTPay: (function() {
            if (currentMode !== 'hourly' || getStr('overtimeFrequency') !== 'one_off') return 0;
            var hw = getVal('hourlyWage');
            var otMultUser = getVal('overtimeRate') || 1.5;
            var dtMult = (gatherConfig && gatherConfig.state && typeof gatherConfig.state.doubleTimeMultiplier === 'number') ? gatherConfig.state.doubleTimeMultiplier : 2.0;
            var otHrs = getVal('overtimeHours');
            var dtHrs = getVal('doubleTimeHours');
            var extras = getVal('commissionAmount') + getVal('bonusAmount');
            var ratePerOTHour, ratePerDTHour;
            if (extras > 0) {
                var hpw = getVal('hoursPerWeek') || 40;
                var weeksPerPay = 52 / payFrequency;
                var proratedAdditions = extras / weeksPerPay;
                var totalHrs = hpw + otHrs + dtHrs;
                var totalStraightPay = (hw * totalHrs) + proratedAdditions;
                var blendedRate = totalHrs > 0 ? (totalStraightPay / totalHrs) : hw;
                // FLSA 29 CFR 778.118: one‑off OT earns straight hourly rate + half‑time premium on the blended rate
                ratePerOTHour = hw + (otMultUser - 1) * blendedRate;
                ratePerDTHour = hw + (dtMult - 1) * blendedRate;
            } else {
                ratePerOTHour = hw * otMultUser;
                ratePerDTHour = hw * dtMult;
            }
            return (ratePerOTHour * otHrs) + (ratePerDTHour * dtHrs);
        })(),
        
        // God Engine Phase 1 Capture
        ytd401k:           getVal('ytd401k'),
        posttaxDeductions: sumDeductions('posttaxDeductions'),
        posttaxList:       getDeductionList('posttaxDeductions'),
        ytdGross:          getVal('ytdGross'),
        // Strict JS type-coercion fix: Ensure blank inputs correctly fall back to ytdGross
        ytdFicaWages:      getStr('ytdFicaWages') !== '' ? getVal('ytdFicaWages') : getVal('ytdGross'),
        extraFederal:      getVal('extraFederal'),
        extraState:        getVal('extraState'),
        dependents:        getVal('dependents'),
        localResidency:    getStr('localResidency') || 'resident',
        totalHoursPerPay:  currentMode === 'hourly' ? ((getVal('hoursPerWeek') || 40) + getVal('overtimeHours') + getVal('doubleTimeHours')) * (52 / payFrequency) : (40 * (52 / payFrequency)),
        recurringHoursPerWeek: currentMode === 'hourly' ? ((getVal('hoursPerWeek') || 40) + (getStr('overtimeFrequency') === 'every_paycheck' ? (getVal('overtimeHours') + getVal('doubleTimeHours')) : 0)) : 40,
        oneOffHours:       (currentMode === 'hourly' && getStr('overtimeFrequency') === 'one_off') ? (getVal('overtimeHours') + getVal('doubleTimeHours')) : 0,

        ytdAdditional:    ytdAdditional,
        exemptSS:          $('exemptSS') ? $('exemptSS').checked : false,
        exemptMedicare:    $('exemptMedicare') ? $('exemptMedicare').checked : false,
        exemptState:       $('exemptState') ? $('exemptState').checked : false,
        mode:              currentMode,
        desiredNetPay:     getVal('desiredNetPay'),
        desiredNetFrequency: getStr('desiredNetFrequency'),
        multipleJobs:      document.getElementById('multipleJobsCheckbox') ? document.getElementById('multipleJobsCheckbox').checked : false,
        homeStateSlug:    homeStateSlug
    };
}

// ---- Update DOM with results ----
function displayResults(result, input) {
    var config = getConfig();
    var pf = input.payFrequency;

    var freqLabelMapFull = config.STATUTORY_LIMITS.PAY_FREQUENCY_LABELS;
    var freqShortLabel = (freqLabelMapFull[pf] || pf+' pays/yr').replace(/\s*\(.*?\)/,'');
    $('payFrequencyDisplay').textContent = freqShortLabel;
    $('payPeriodDisplay').textContent = 'Current Period';

    var earningsHTML =
        '<tr><td>Gross Pay</td><td>' + formatCurrency(result.grossPerPay) +
        '</td><td>' + formatCurrency(result.grossAnnual) + '</td></tr>';
    $('earningsTable').innerHTML = earningsHTML;
    // UI FIX: Render the exact mathematically capped amounts from the engine, not the raw user inputs
    var pretaxHTML = '';
    var actRetirement = result.pretaxRetirementPerPay !== undefined ? result.pretaxRetirementPerPay : (input.pretaxRetirement || 0);
    var actHealth = result.pretaxHealthPerPay !== undefined ? result.pretaxHealthPerPay : (input.pretaxHealth || 0);
    var actCommuter = result.pretaxCommuterPerPay !== undefined ? result.pretaxCommuterPerPay : (input.pretaxCommuter || 0);

    if (actRetirement > 0) {
        var max401kAnnual = (config && config.STATUTORY_LIMITS && typeof config.STATUTORY_LIMITS.MAX_401K_ANNUAL === 'number') ? config.STATUTORY_LIMITS.MAX_401K_ANNUAL : Infinity;
        var annualRetirement401k = Math.min(actRetirement * pf, max401kAnnual);
        pretaxHTML += '<tr><td>Retirement (401k)</td><td>-' + formatCurrency(actRetirement) + 
                      '</td><td>-' + formatCurrency(annualRetirement401k) + '</td></tr>';
    }
    if (actHealth > 0) {
        pretaxHTML += '<tr><td>Health/FSA</td><td>-' + formatCurrency(actHealth) + 
                      '</td><td>-' + formatCurrency(actHealth * pf) + '</td></tr>';
    }
    if (actCommuter > 0) {
        pretaxHTML += '<tr><td>Commuter/Transit</td><td>-' + formatCurrency(actCommuter) + 
                      '</td><td>-' + formatCurrency(actCommuter * pf) + '</td></tr>';
    }
    
    var pretaxSection = $('pretaxSection');
    if (pretaxHTML !== '') {
        $('pretaxTable').innerHTML = pretaxHTML;
        pretaxSection.style.display = '';
    } else { pretaxSection.style.display = 'none'; }

    var stateLabel = config && config.stateName ? config.stateName + ' State Tax' : 'State Tax';
    var stateRateLabel = config && config.state && config.state.type === 'flat'
        ? formatPercentage(config.state.rate) : 'Variable';

    var ssRateDisplay = config.SS_RATE;
    var medRateDisplay = config.MEDICARE_RATE;

    var taxesHTML =
        '<tr><td>Federal Income Tax</td><td>' + formatCurrency(result.federalTaxPerPay) +
        '</td><td>Variable</td><td>' + formatCurrency(result.federalTaxAnnual) + '</td></tr>' +
        '<tr><td>' + escHTML(stateLabel) + '</td><td>' + formatCurrency(result.stateTaxPerPay) +
        '</td><td>' + stateRateLabel + '</td><td>' + formatCurrency(result.stateTaxAnnual) + '</td></tr>' +
        '<tr><td>Social Security</td><td>' + formatCurrency(result.ssTaxPerPay) +
        '</td><td>' + formatPercentage(ssRateDisplay) + '</td><td>' + formatCurrency(result.ssTaxAnnual) + '</td></tr>' +
        '<tr><td>Medicare</td><td>' + formatCurrency(result.medicarePerPay) +
        '</td><td>' + formatPercentage(medRateDisplay) + '</td><td>' + formatCurrency(result.medicareAnnual) + '</td></tr>';

    // Append State Additional Taxes (CA SDI, WA Cents-per-hour, etc.)
    if (result.additionalTaxes && result.additionalTaxes.length > 0) {
        result.additionalTaxes.forEach(function(tax) {
            if (tax.amount > 0) {
                taxesHTML += '<tr><td>' + escHTML(tax.name) + '</td><td>' + formatCurrency(tax.amount) + 
                             '</td><td>State</td><td>' + formatCurrency(tax.amountAnnual || (tax.amount * pf)) + '</td></tr>';
            }
        });
    }

    // Append Local City/County Taxes
    if (result.localTaxPerPay > 0) {
        taxesHTML += '<tr><td>Local / City Tax</td><td>' + formatCurrency(result.localTaxPerPay) + 
                     '</td><td>Local</td><td>' + formatCurrency(result.localTaxAnnual) + '</td></tr>';
    }

    // Update the DOM element
    $('taxesTable').innerHTML = taxesHTML;

    var posttaxList = getDeductionList('posttaxDeductions');
    var posttaxSection = $('posttaxSection');
    if (posttaxList.length > 0) {
        var posttaxHTML = '';
        var postTaxScale = 1;
        // COMPLIANCE FIX: Scale UI rendering if engine clamped post-tax deductions due to insufficient cash
        if (input.posttaxDeductions > 0 && result.posttaxPerPay < input.posttaxDeductions) {
            postTaxScale = result.posttaxPerPay / input.posttaxDeductions;
        }
        
        for (var q = 0; q < posttaxList.length; q++) {
            var actualAmt = posttaxList[q].amount * postTaxScale;
            posttaxHTML += '<tr><td>' + escHTML(posttaxList[q].name) + '</td><td>-' +
                formatCurrency(actualAmt) + '</td><td>-' +
                formatCurrency(actualAmt * pf) + '</td></tr>';
        }
        $('posttaxTable').innerHTML = posttaxHTML;
        posttaxSection.style.display = '';
    } else { posttaxSection.style.display = 'none'; }

    $('netPayCurrent').textContent = formatCurrency(result.netPerPay);
    if (result.netPerPay === 0) {
        var hint = document.createElement('small');
        hint.textContent = ' (Your deductions used all your pay)';
        hint.style.color = 'var(--pc-text-muted)';
        $('netPayCurrent').appendChild(hint);
    }
    $('netPayAnnual').textContent  = formatCurrency(result.netAnnual);

    var effectiveRate = result.grossAnnual > 0 ? (result.totalTaxAnnualRaw / result.grossAnnual) : 0;
    var takeHomeRate = result.grossAnnual > 0 ? (result.netAnnual / result.grossAnnual) : 0;

    $('effectiveTaxRate').textContent  = formatPercentage(effectiveRate);
    $('takeHomePercentage').textContent = formatPercentage(takeHomeRate);

    // Marginal Tax Rate
    var marginalRate = 0;
    try {
        var increments = [100, 1000, 5000];
        var totalExtraTax = 0;
        var totalIncrement = 0;
        for (var i = 0; i < increments.length; i++) {
            var testInput = JSON.parse(JSON.stringify(input));
            testInput.annualSalary += increments[i];
            var testResult = PaycheckEngine.calculatePaycheck(testInput, config);
            totalExtraTax += testResult.totalTaxAnnualRaw - result.totalTaxAnnualRaw;
            totalIncrement += increments[i];
        }
        marginalRate = totalExtraTax / totalIncrement;
    } catch(e) {}
    var marginalEl = $('marginalTaxRate');
    if (marginalEl) marginalEl.textContent = formatPercentage(marginalRate);

    // UI FIX: Use engine-clamped results for breakdown to ensure exact mathematical reconciliation with the Pie Chart
    var totalPretax = (result.pretaxRetirementPerPay || 0) + (result.pretaxHealthPerPay || 0) + (result.pretaxCommuterPerPay || 0);
    var breakdown = [
        { label: 'Federal Income Tax', amount: result.federalTaxPerPay, type: 'tax' },
        { label: stateLabel,           amount: result.stateTaxPerPay,   type: 'tax' },
        { label: 'Social Security',    amount: result.ssTaxPerPay,      type: 'tax' },
        { label: 'Medicare',           amount: result.medicarePerPay,   type: 'tax' },
        { label: 'Pre-tax Deductions', amount: totalPretax,            type: 'deduction' },
        { label: 'Post-tax Deductions', amount: result.posttaxPerPay, type: 'deduction' },
        { label: 'Take-Home Pay',      amount: result.netPerPay,        type: 'take-home' }
    ];

    var breakdownHTML = '';
    for (var b = 0; b < breakdown.length; b++) {
        var item = breakdown[b];
        if (item.amount < 0.005 && item.type !== 'take-home') continue;
        var pct = result.grossPerPay > 0 ? (item.amount / result.grossPerPay) : 0;
        breakdownHTML +=
            '<div class="breakdown-item ' + item.type + '">' +
            '<span class="breakdown-label">' + escHTML(item.label) + '</span>' +
            '<span class="breakdown-amount">' + formatCurrency(item.amount) + '</span>' +
            '<span class="breakdown-percentage">' + formatPercentage(pct) + '</span>' +
            '</div>';
    }
    $('moneyBreakdown').innerHTML = breakdownHTML;

    var ssWageBase = config.SS_WAGE_BASE;
    var ssPct = Math.min(100, (result.grossAnnual / ssWageBase) * 100);
    $('ssProgress').style.width = ssPct + '%';
    $('ssProgressText').textContent = formatCurrency(result.grossAnnual) + ' of ' + formatCurrency(ssWageBase) + ' (' + ssPct.toFixed(1) + '%)';

    // UI SCALABILITY FIX: Ensure progress bar doesn't break or show NaN if JSON is missing the threshold object
    var medThreshold = config.MEDICARE_ADDITIONAL_THRESHOLD.employer_mandate;
    var medPct = Math.min(100, (result.grossAnnual / medThreshold) * 100);
    $('medicareProgress').style.width = medPct + '%';
    $('medicareProgressText').textContent = formatCurrency(result.grossAnnual) + ' of ' + formatCurrency(medThreshold) + ' (' + medPct.toFixed(1) + '%)';

    renderCharts(result, input);
    displayTaxTips(result, input);
    displayLifestyleInsights(result);
    displaySalaryBreakdown(result, input);

    $('resultsSection').classList.add('show');

    var liveRegion = $('resultsLiveRegion');
    if (liveRegion) {
        liveRegion.textContent = 'Calculation complete. Net pay: ' + formatCurrency(result.netPerPay) + ' per period, ' + formatCurrency(result.netAnnual) + ' annually.';
    }

    // Smart Auto-Scroll to results (iOS Compatibility Fix)
    setTimeout(function() {
        var ios = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
        var hero = document.querySelector('.net-pay-hero');
        if (hero) {
            hero.scrollIntoView({
                behavior: ios ? 'auto' : 'smooth',
                block: 'start'
            });
        }
    }, 100);
}

// ---- Chart.js Integration ----
var chartJsLoaded = false, chartJsLoading = false;
function loadChartJs(callback) {
    if (window.Chart) { callback(); return; }
    if (chartJsLoading) {
        var attempts = 0;
        var wait = setInterval(function () {
            if (window.Chart) { clearInterval(wait); callback(); }
            else if (attempts > 50) { clearInterval(wait); }
            attempts++;
        }, 100);
        return;
    }
    chartJsLoading = true;
    var s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.2/dist/chart.umd.min.js';
    s.crossOrigin = 'anonymous';
    s.integrity = 'sha384-e6cc9LaIG7xZ3XD5B+jtr1NhTWPQGQdRCh6xiZ+ZFUtWCpg4ycv3Sh+SkZoopvUY';
    s.onload = function () { chartJsLoading = false; callback(); };
    s.onerror = function () { chartJsLoading = false; };
    document.head.appendChild(s);
}

function renderCharts(result, input) {
    loadChartJs(function () {
        if (pieChartInstance) pieChartInstance.destroy();
        if (barChartInstance) barChartInstance.destroy();
        if (lineChartInstance) lineChartInstance.destroy();

        var config = getConfig();
        var stateLabel = config && config.stateName ? config.stateName + ' Tax' : 'State Tax';

        if ($('pieChart')) {
            // Compose the pie so that the sum of every slice equals exactly result.grossPerPay.
            // Uncollected tax is surfaced via the dedicated warning banner; it is not a slice.
            var totalTaxClamped = result.federalTaxPerPay + result.stateTaxPerPay + result.ssTaxPerPay + result.medicarePerPay + result.localTaxPerPay;
            var actualAddl = 0; if (result.additionalTaxes) { result.additionalTaxes.forEach(function(t) { actualAddl += t.amount; }); }
            totalTaxClamped += actualAddl;
            var payableGrossPerPay = result.grossPerPay - (input.cashTips || 0);
            var totalPretaxSlice = (result.pretaxRetirementPerPay || 0) + (result.pretaxHealthPerPay || 0) + (result.pretaxCommuterPerPay || 0);
            var cashConsumed = totalTaxClamped + totalPretaxSlice + result.posttaxPerPay + result.netPerPay;
            var tipsRetained = Math.max(0, result.grossPerPay - cashConsumed);

            var rawData = [result.netPerPay, result.federalTaxPerPay, result.stateTaxPerPay, result.ssTaxPerPay, result.medicarePerPay, totalPretaxSlice, tipsRetained, result.posttaxPerPay, result.localTaxPerPay, actualAddl];

            var rawLabels = [
                'Net Take-Home', 'Federal Tax', 'State Tax', 'Social Security',
                'Medicare', 'Pre-tax Deductions', 'Cash Tips (Retained)',
                'Post-tax Deductions', 'Local Tax', 'Additional State Tax'
            ];

            var rawColors = [
                '#16A34A', '#3b82f6', '#8b5cf6', '#f59e0b',
                '#ef4444', '#6b7280', '#10b981',
                '#6366f1', '#ec4899', '#f97316'
            ];

            var pieData = [], pieLabels = [], pieColors = [];
            for (var i = 0; i < rawData.length; i++) {
                if (rawData[i] > 0) {
                    pieData.push(rawData[i]);
                    pieLabels.push(rawLabels[i]);
                    pieColors.push(rawColors[i]);
                }
            }
            var piePlaceholder = document.querySelector('#pieChart').closest('.chart-container').querySelector('.chart-placeholder');
            if (piePlaceholder) piePlaceholder.style.display = 'none';
            pieChartInstance = new Chart($('pieChart'), {
                type: 'pie', data: { labels: pieLabels, datasets: [{ data: pieData, backgroundColor: pieColors }] },
                options: { responsive: true, maintainAspectRatio: false }
            });
        }

        if ($('barChart')) {
            var barLabels = ['Federal', 'State', 'Soc Sec', 'Medicare', 'Local', 'Addl.'];
            var barColors = ['#ef4444', '#f59e0b', '#8b5cf6', '#06b6d4', '#ec4899', '#6366f1'];
            var addlSum = 0;
            if (result.additionalTaxes) result.additionalTaxes.forEach(function(t) { addlSum += t.amount; });
            var barData = [result.federalTaxPerPay, result.stateTaxPerPay, result.ssTaxPerPay, result.medicarePerPay, result.localTaxPerPay || 0, addlSum];
            var barPlaceholder = document.querySelector('#barChart').closest('.chart-container').querySelector('.chart-placeholder');
            if (barPlaceholder) barPlaceholder.style.display = 'none';
            barChartInstance = new Chart($('barChart'), {
                type: 'bar', data: { labels: barLabels, datasets: [{ label: 'Tax Amount ($)', data: barData, backgroundColor: barColors }] },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
            });
        }

        if ($('lineChart')) {
            var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
            var lineData = Array(12).fill(result.netAnnual / 12);
            var linePlaceholder = document.querySelector('#lineChart').closest('.chart-container').querySelector('.chart-placeholder');
            if (linePlaceholder) linePlaceholder.style.display = 'none';
            lineChartInstance = new Chart($('lineChart'), {
                type: 'line', data: { labels: months, datasets: [{ label: 'Monthly Net', data: lineData, borderColor: '#10b981', fill: true, backgroundColor: 'rgba(16,185,129,0.1)' }] },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
            });
        }
    });
}

// ---- Tax Tips & Lifestyle ----
function displayTaxTips(result, input) {
    if (!$('taxTip')) return;
    var totalPretax = (input.pretaxRetirement || 0) + (input.pretaxHealth || 0) + (input.pretaxCommuter || 0);
    var tip = totalPretax < 100 ? 'Consider adding to a 401(k) to lower taxable income.' : 'Great job using pre-tax deductions!';
    $('tipContent').textContent = tip;
    $('taxTip').classList.add('show');
}

function displayLifestyleInsights(result) {
    if (!$('lifestyleInsights')) return;
    var config = getConfig();
    var monthly = result.netAnnual / 12;

    if (monthly < 500) {
        $('lifestyleInsights').style.display = 'none';
        return;
    }
    var budgetDefaults = config.BUDGET_DEFAULTS.items;
    var items = budgetDefaults;
    var html = '';
    for(var i=0; i<items.length; i++) {
        var it = items[i];
        html += '<div class="lifestyle-item">' +
                '<span class="lifestyle-icon">' + it.icon + '</span>' +
                '<div class="lifestyle-label">' + it.label + ' (' + (it.pct*100).toFixed(0) + '%)</div>' +
                '<div class="lifestyle-value">' + formatCurrency(monthly * it.pct) + '</div>' +
                '</div>';
    }
    $('lifestyleContent').innerHTML = html;
    $('lifestyleInsights').style.display = '';
}

function displaySalaryBreakdown(result, input) {
    var body = $('salaryBreakdownBody');
    if (!body) return;
    var config = getConfig() || {};
    
    var annualGross = result.grossAnnual;
    var annualNet = result.netAnnual;
    
if (!config.STATUTORY_LIMITS || typeof config.STATUTORY_LIMITS.ANNUAL_WORK_HOURS !== 'number') {
    throw new Error('FATAL: STATUTORY_LIMITS.ANNUAL_WORK_HOURS missing from JSON.');
}
if (typeof config.STATUTORY_LIMITS.ANNUAL_WORK_DAYS !== 'number') {
    throw new Error('FATAL: STATUTORY_LIMITS.ANNUAL_WORK_DAYS missing from JSON.');
}
var workingHoursAnnual = config.STATUTORY_LIMITS.ANNUAL_WORK_HOURS;
var workingDaysAnnual  = config.STATUTORY_LIMITS.ANNUAL_WORK_DAYS;
    var annualHrs = (input.mode === 'hourly' && input.totalHoursPerPay) ? (input.totalHoursPerPay * input.payFrequency) : (input.hoursPerWeek ? input.hoursPerWeek * 52 : workingHoursAnnual);
    var annualDays = workingDaysAnnual;
    var rows = [];
    rows.push({ label: 'Yearly', div: 1 });

    if (!config.STATUTORY_LIMITS || !Array.isArray(config.STATUTORY_LIMITS.VALID_PAY_FREQUENCIES)) {
        throw new Error('FATAL: STATUTORY_LIMITS.VALID_PAY_FREQUENCIES missing from JSON.');
    }
    var validFreqs = config.STATUTORY_LIMITS.VALID_PAY_FREQUENCIES;
    var freqMap = config.STATUTORY_LIMITS.PAY_FREQUENCY_LABELS || {};

    validFreqs.slice().sort(function(a, b){ return a - b; }).forEach(function(f) {
        var label = (freqMap[f] || (f + ' pays/yr')).replace(/\s*\(.*?\)/, '');
        rows.push({ label: label, div: f });
    });
    rows.push({ label: 'Daily', div: annualDays });
    rows.push({ label: 'Hourly', div: annualHrs > 0 ? annualHrs : workingHoursAnnual });

    var freqLabelMap = {};
    Object.keys(config.STATUTORY_LIMITS.PAY_FREQUENCY_LABELS).forEach(function(k) {
        freqLabelMap[k] = config.STATUTORY_LIMITS.PAY_FREQUENCY_LABELS[k].replace(/\s*\(.*?\)/, '');
    });
    var currentFreqLabel = freqLabelMap[input.payFrequency] || '';
    
    // Filter out rows that match the current selected frequency to reduce redundancy
    var filteredRows = rows.filter(function(r) { 
        return r.label !== currentFreqLabel && (r.label !== 'Yearly' || currentFreqLabel !== 'Annually'); 
    });
    
    var html = '';
    filteredRows.forEach(function(row) {
        html += '<tr>' +
                '<td><strong>' + row.label + '</strong></td>' +
                '<td>' + formatCurrency(annualGross / row.div) + '</td>' +
                '<td>' + formatCurrency(annualNet / row.div) + '</td>' +
                '</tr>';
    });
    body.innerHTML = html;
}

// ---- jsPDF Export ----
var jspdfLoading = false;
function loadPdfLibraries(cb) {
    if (window.jspdf && window.jspdf.jsPDF && window.jspdf.jsPDF.API && window.jspdf.jsPDF.API.autoTable) { cb(); return; }
    if (jspdfLoading) {
        var itv = setInterval(function() {
            if (window.jspdf && window.jspdf.jsPDF && window.jspdf.jsPDF.API && window.jspdf.jsPDF.API.autoTable) { clearInterval(itv); cb(); }
        }, 100);
        return;
    }
    jspdfLoading = true;
    var s1 = document.createElement('script');
    s1.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
    s1.crossOrigin = 'anonymous';
    s1.integrity = 'sha384-JcnsjUPPylna1s1fvi1u12X5qjY5OL56iySh75FdtrwhO/SWXgMjoVqcKyIIWOLk';
    s1.onload = function() {
        var s2 = document.createElement('script');
        s2.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.23/jspdf.plugin.autotable.min.js';
        s2.crossOrigin = 'anonymous';
        s2.integrity = 'sha384-QQBwnzmpf8eCm7WvgJ/dpvJ51cajsTkfDMgOq5QVBZav9687X5xjlZo8zroLyU3+';
        s2.onload = function() { jspdfLoading = false; cb(); };
        s2.onerror = function() { jspdfLoading = false; showCalcAlert('⚠ Failed to load PDF library. Please check your connection.', false); };
        document.head.appendChild(s2);
    };
    s1.onerror = function() { jspdfLoading = false; showCalcAlert('⚠ Failed to load PDF library. Please check your connection.', false); };
    document.head.appendChild(s1);
}

function downloadPDF() {
    if (!$('resultsSection').classList.contains('show')) { showCalcAlert('⚠ Please calculate first.', true); return; }
    loadPdfLibraries(function () {
        var doc = new window.jspdf.jsPDF();
        var config = getConfig() || {};
        
        // Header
        doc.setFontSize(22);
        doc.setTextColor(40, 40, 40);
        doc.text("PAYCHECK SUMMARY", 14, 22);
        
        doc.setFontSize(10);
        doc.setTextColor(100, 100, 100);
        doc.text("Generated: " + new Date().toLocaleString(), 14, 30);
        doc.text("State: " + (config.stateName || "N/A"), 14, 35);
        
        // Data
        var tableData = [];
        var earnRows = $('earningsTable').rows;
        for(var i=0; i<earnRows.length; i++) {
            tableData.push([earnRows[i].cells[0].innerText, earnRows[i].cells[1].innerText, earnRows[i].cells[2].innerText]);
        }
        if ($('pretaxSection').style.display !== 'none') {
            var prRows = $('pretaxTable').rows;
            for(var i=0; i<prRows.length; i++) {
                tableData.push([prRows[i].cells[0].innerText, prRows[i].cells[1].innerText, prRows[i].cells[2].innerText]);
            }
        }
        var taxRows = $('taxesTable').rows;
        for(var i=0; i<taxRows.length; i++) {
            tableData.push([taxRows[i].cells[0].innerText, taxRows[i].cells[1].innerText, taxRows[i].cells[3].innerText]);
        }
        if ($('posttaxSection').style.display !== 'none') {
            var poRows = $('posttaxTable').rows;
            for(var i=0; i<poRows.length; i++) {
                tableData.push([poRows[i].cells[0].innerText, poRows[i].cells[1].innerText, poRows[i].cells[2].innerText]);
            }
        }

        doc.autoTable({
            startY: 45,
            head: [['Description', 'Current Period', 'Annual Projection']],
            body: tableData,
            theme: 'striped',
            headStyles: { fillColor: [41, 128, 185], textColor: 255 },
            alternateRowStyles: { fillColor: [245, 245, 245] }
        });
        
        var finalY = doc.lastAutoTable.finalY + 15;
        doc.setFontSize(14);
        doc.setTextColor(0, 0, 0);
        doc.text("ESTIMATED NET PAY", 14, finalY);
        doc.setFontSize(24);
        doc.setTextColor(16, 185, 129);
        doc.text($('netPayCurrent').textContent, 14, finalY + 12);

        var finalY2 = finalY + 22;
        doc.setFontSize(14);
        doc.setTextColor(0, 0, 0);
        doc.text("ESTIMATED ANNUAL NET PAY", 14, finalY2);
        doc.setFontSize(18);
        doc.setTextColor(16, 185, 129);
        doc.text($('netPayAnnual').textContent, 14, finalY2 + 10);
        
        doc.setFontSize(8);
        doc.setTextColor(150, 150, 150);
        doc.text("This report is for educational purposes only and is not official tax advice.", 14, 285);
        
        doc.save('paycheck-report.pdf');
    });
}

function downloadCSV() {
    if (!$('resultsSection').classList.contains('show')) { showCalcAlert('⚠ Please calculate first.', true); return; }
    
    var csvRows = [
        ['Description', 'Current Period', 'Annual Projection'],
    ];

    var earnRows = $('earningsTable').rows;
    for(var i=0; i<earnRows.length; i++) {
        csvRows.push([earnRows[i].cells[0].innerText.replace(/[\$,]/g, ''), earnRows[i].cells[1].innerText.replace(/[\$,]/g, ''), earnRows[i].cells[2].innerText.replace(/[\$,]/g, '')]);
    }
    
    if ($('pretaxSection').style.display !== 'none') {
        var prRows = $('pretaxTable').rows;
        for(var i=0; i<prRows.length; i++) {
            csvRows.push([prRows[i].cells[0].innerText.replace(/[\$,]/g, ''), prRows[i].cells[1].innerText.replace(/[\$,]/g, ''), prRows[i].cells[2].innerText.replace(/[\$,]/g, '')]);
        }
    }
    
    var taxRows = $('taxesTable').rows;
    for(var i=0; i<taxRows.length; i++) {
        csvRows.push([taxRows[i].cells[0].innerText.replace(/[\$,]/g, ''), taxRows[i].cells[1].innerText.replace(/[\$,]/g, ''), taxRows[i].cells[3].innerText.replace(/[\$,]/g, '')]);
    }
    
    if ($('posttaxSection').style.display !== 'none') {
        var poRows = $('posttaxTable').rows;
        for(var i=0; i<poRows.length; i++) {
            csvRows.push([poRows[i].cells[0].innerText.replace(/[\$,]/g, ''), poRows[i].cells[1].innerText.replace(/[\$,]/g, ''), poRows[i].cells[2].innerText.replace(/[\$,]/g, '')]);
        }
    }
    
    csvRows.push(['', '', '']);
    csvRows.push(['ESTIMATED NET PAY (TAKE-HOME)', $('netPayCurrent').textContent, $('netPayAnnual').textContent]);

    // Prevent CSV injection: prefix cells starting with =, +, -, @, tab, or CR
    var dangerousFirstChars = /^[=\+\-@\t\r]/;
    var safeRows = csvRows.map(function(row) {
        return row.map(function(cell) {
            if (typeof cell === 'string' && dangerousFirstChars.test(cell)) {
                return "'" + cell;
            }
            return cell;
        }).join(",");
    });
    var csvContent = safeRows.join("\n");
    var blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    var link = document.createElement("a");
    if (link.download !== undefined) {
        var url = URL.createObjectURL(blob);
        link.setAttribute("href", url);
        link.setAttribute("download", "paycheck-data.csv");
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }
}

// ---- Utilities (Share, Save) ----

function shareResults() {
    var urlToShare = window.location.href;
    var btn = $('shareResultsBtn');
    var oldText = btn ? btn.innerHTML : '';

    function showSuccess() {
        if (btn) {
            btn.innerHTML = '✓ Copied!';
            setTimeout(function() { btn.innerHTML = oldText; }, 2000);
        }
    }

    if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(urlToShare).then(showSuccess);
    } else {
        var dummy = document.createElement('input');
        document.body.appendChild(dummy);
        dummy.value = urlToShare;
        dummy.select();
        try {
            document.execCommand('copy');
            showSuccess();
        } catch (err) {
            console.error('Copy failed', err);
        }
        document.body.removeChild(dummy);
    }
}

function getStorageKey() { 
    var config = getConfig();
    return 'pcCalcHistory_' + (config && config.stateSlug ? config.stateSlug : 'default'); 
}

function saveCalculation() {
    if (!$('resultsSection').classList.contains('show')) return;
    var note = getStr('calculationNote') || 'Saved Calculation';
    var data = {
        version: "1.0",
        date: new Date().toLocaleDateString(),
        note: note,
        net: $('netPayCurrent').textContent,
        input: gatherInput()
    };
    var saved = JSON.parse(localStorage.getItem(getStorageKey()) || '[]');
    saved.unshift(data); localStorage.setItem(getStorageKey(), JSON.stringify(saved.slice(0, 10)));
    $('calculationNote').value = '';
    displaySavedCalculations();
}

function displaySavedCalculations() {
    var list = $('savedCalculationsList');
    if (!list) return;
    var saved = JSON.parse(localStorage.getItem(getStorageKey()) || '[]');
    if (saved.length === 0) { $('savedCalculationsDisplay').style.display = 'none'; return; }
    var html = '';
    for(var i=0; i<saved.length; i++) {
        var s = saved[i];
        html += '<div class="history-item">' +
                '<div class="history-header"><span class="history-date">' + escHTML(s.date) + '</span></div>' +
                '<div class="history-note">' + escHTML(s.note || 'Saved Calculation') + '</div>' +
                '<div class="history-summary"><div class="history-summary-item"><span>Net Pay:</span><strong>' + escHTML(s.net) + '</strong></div></div>' +
                '<div class="history-actions">' +
                '<button type="button" class="btn btn-load" data-pc-action="load" data-pc-index="' + i + '">&#128194; View</button>' +
                '<button type="button" class="btn btn-delete" data-pc-action="delete" data-pc-index="' + i + '">&#10060; Delete</button>' +
                '</div></div>';
    }
    list.innerHTML = html;
    $('savedCalculationsDisplay').style.display = '';
}

window.pcDeleteCalculation = function(index) {
    var saved = JSON.parse(localStorage.getItem(getStorageKey()) || '[]');
    saved.splice(index, 1);
    localStorage.setItem(getStorageKey(), JSON.stringify(saved));
    displaySavedCalculations();
};

window.pcLoadCalculation = function(index) {
    var saved = JSON.parse(localStorage.getItem(getStorageKey()) || '[]');
    var data = saved[index];
    if(!data) return;
    
    var inp = data.input;
    if(!inp) {
        showCalcAlert('This saved calculation is from an older version and cannot be fully loaded.', true);
        return;
    }

    // Restore Mode
    if (inp.mode === 'reverse') {
        setMode('reverse');
        if ($('desiredNetPay')) $('desiredNetPay').value = inp.desiredNetPay || '';
        if ($('desiredNetFrequency')) $('desiredNetFrequency').value = inp.desiredNetFrequency || 'Monthly';
    } else if (inp.mode === 'hourly' || inp.hourlyWage > 0) {
        setMode('hourly');
        if ($('hourlyWage')) $('hourlyWage').value = inp.hourlyWage;
        if ($('hoursPerWeek')) $('hoursPerWeek').value = inp.hoursPerWeek || 40;
        if ($('overtimeHours')) $('overtimeHours').value = inp.overtimeHours || 0;
        if ($('overtimeRate')) $('overtimeRate').value = inp.overtimeRate || 1.5;
    } else {
        setMode('annual');
        if (inp.annualSalary) $('annualSalary').value = inp.annualSalary;
    }

    // Restore Common Inputs
    var FIELD_RESTORE_MAP = {
        payFrequency:'payFrequency', bonusAmount:'bonus', bonusTaxMethod:'bonusTaxMethod',
        bonusFrequency:'bonusFrequency', commissionAmount:'commission', filingStatus:'filingStatus',
        dependents:'dependents', extraFederal:'extraFederal', extraState:'extraState',
        ytdGross:'ytdGross', ytdFicaWages:'ytdFicaWages',
        pretaxRetirement:'pretaxRetirement', pretaxHealth:'pretaxHealth', pretaxCommuter:'pretaxCommuter',
        cashTips:'cashTips', cashTipsFrequency:'cashTipsFrequency', w4OtherIncomeAnnual:'w4OtherIncomeAnnual',
        w4DeductionsAnnual:'w4DeductionsAnnual', nonResidentAllocation:'nonResidentAllocation',
        localResidency:'localResidency', overtimeHours:'overtimeHours', overtimeRate:'overtimeRate',
        doubleTimeHours:'doubleTimeHours', overtimeFrequency:'overtimeFrequency', hoursPerWeek:'hoursPerWeek',
        exemptSS: 'exemptSS', exemptMedicare: 'exemptMedicare', exemptState: 'exemptState',
        multipleJobsCheckbox: 'multipleJobs', homeState: 'homeStateSlug', employerSizeOver25: 'employerSizeOver25'
    };
    Object.keys(FIELD_RESTORE_MAP).forEach(function(domId){
        var inpKey = FIELD_RESTORE_MAP[domId];
        if (inp[inpKey] !== undefined && $(domId)) {
            var el = $(domId);
            if (el.type === 'checkbox') el.checked = !!inp[inpKey];
            else el.value = inp[inpKey];
        }
    });

    if (inp.ytdAdditional) {
        Object.keys(inp.ytdAdditional).forEach(function(key) {
            var el = $('ytd_' + key);
            if (el) el.value = inp.ytdAdditional[key];
        });
    }

    if (inp.posttaxList && inp.posttaxList.length > 0) {
        var pot = $('posttaxDeductions');
        if (pot) {
            pot.innerHTML = '';
            inp.posttaxList.forEach(function(item) {
                var row = document.createElement('div');
                row.className = 'deduction-row';

                var nameInput = document.createElement('input');
                nameInput.type = 'text';
                nameInput.className = 'deduction-name';
                nameInput.value = String(item.name || '');

                var amtInput = document.createElement('input');
                amtInput.type = 'number';
                amtInput.className = 'deduction-amount';
                amtInput.value = String(parseFloat(item.amount) || 0);

                var btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'btn-remove';
                btn.textContent = '×';

                row.appendChild(nameInput);
                row.appendChild(amtInput);
                row.appendChild(btn);
                pot.appendChild(row);
            });
        }
    }
    
    // Trigger Recalculate
    calculate();

    // Show UI Notification
    var alertEl = $('calcAlert');
    if (alertEl) {
        alertEl.textContent = "⚠️ Viewing saved calculation from " + data.date;
        alertEl.style.display = 'block';
        window.scrollTo({top: 0, behavior: 'smooth'});
    }
};

function setMode(mode) {
    // COMPLIANCE FIX: Synchronously update the global mode flag AND the DOM to prevent all async race conditions
    currentMode = mode;
    
    if (mode !== 'reverse') {
        if ($('desiredNetPay')) $('desiredNetPay').value = '';
        if ($('desiredNetFrequency')) $('desiredNetFrequency').value = '12';
    }
    
    var tAnnual = $('toggleAnnual');
    var tHourly = $('toggleHourly');
    var tReverse = $('toggleReverse');

    if (tAnnual) tAnnual.classList.toggle('active', mode === 'annual');
    if (tHourly) tHourly.classList.toggle('active', mode === 'hourly');
    if (tReverse) tReverse.classList.toggle('active', mode === 'reverse');

    // Aggressively hide all mode-specific groups
    var groupsToHide = [
        'annualGroup', 'hourlyGroup', 'hoursGroup', 'overtimeGroup', 
        'overtimeRateGroup', 'doubleTimeGroup', 'otFreqGroup', 'reverseGroup'
    ];
    for (var i = 0; i < groupsToHide.length; i++) {
        var el = $(groupsToHide[i]);
        if (el) el.style.display = 'none';
    }

    // Show the correct groups based on active mode safely
    if (mode === 'hourly') {
        if ($('hourlyGroup')) $('hourlyGroup').style.display = 'block';
        if ($('hoursGroup')) $('hoursGroup').style.display = 'block';
        if ($('overtimeGroup')) $('overtimeGroup').style.display = 'block';
        if ($('overtimeRateGroup')) $('overtimeRateGroup').style.display = 'block';
        if ($('doubleTimeGroup')) $('doubleTimeGroup').style.display = 'block';
        if ($('otFreqGroup')) $('otFreqGroup').style.display = 'block';
    } else if (mode === 'annual') {
        if ($('annualGroup')) $('annualGroup').style.display = 'block';
    } else if (mode === 'reverse') {
        if ($('reverseGroup')) $('reverseGroup').style.display = 'block';
    }

    // Hide results and clear alerts when changing modes
    if ($('resultsSection')) $('resultsSection').classList.remove('show');
    if ($('saveSection')) $('saveSection').style.display = 'none';
    if ($('calcAlert')) $('calcAlert').style.display = 'none';
}

function updateURLParams(input) {
    var params = new URLSearchParams();
    if (currentMode === 'reverse') {
        params.set('pc_mode', 'reverse');
        if (input.desiredNetPay) params.set('pc_desired_net', input.desiredNetPay);
        if (input.desiredNetFrequency) params.set('pc_desired_freq', input.desiredNetFrequency);
    } else if (currentMode === 'hourly') {
        params.set('pc_mode', 'hourly');
        if (input.hourlyWage) params.set('pc_rate', input.hourlyWage);
        if (input.hoursPerWeek) params.set('pc_hours', input.hoursPerWeek);
        if (input.overtimeHours) params.set('pc_ot', input.overtimeHours);
        if (input.doubleTimeHours) params.set('pc_dt', input.doubleTimeHours);
    } else {
        params.set('pc_mode', 'annual');
        if (input.annualSalary) params.set('pc_salary', input.annualSalary);
    }
    params.set('pc_freq', input.payFrequency);
    params.set('pc_status', input.filingStatus);
    if (input.bonus > 0) params.set('pc_bn', input.bonus);
    if (input.bonusTaxMethod !== 'aggregate') params.set('pc_btm', input.bonusTaxMethod);
    if (input.dependents > 0) params.set('pc_deps', input.dependents);
    if (input.multipleJobs) params.set('pc_mj', '1');
    if (input.homeStateSlug) params.set('pc_hs', input.homeStateSlug);
    if (input.employerSizeOver25) params.set('pc_es', '1');
    
    var newURL = window.location.pathname + '?' + params.toString();
    window.history.replaceState(null, '', newURL);
}

function loadFromURL() {
    var urlParams = new URLSearchParams(window.location.search);
    var config = getConfig();
    if (!config) return;
    
    // Only process URL parameters if pc_mode actually exists in the URL.
    // Otherwise, respect the shortcode's default mode (which is already stored in currentMode).
    if (!urlParams.has('pc_mode')) return;

    var mode = urlParams.get('pc_mode');

    if (mode === 'reverse') {
        setMode('reverse');
        if ($('desiredNetPay')) $('desiredNetPay').value = urlParams.get('pc_desired_net') || '';
        if ($('desiredNetFrequency')) $('desiredNetFrequency').value = urlParams.get('pc_desired_freq') || '12';
    } else if (mode === 'hourly') {
        setMode('hourly');
        if ($('hourlyWage')) $('hourlyWage').value = urlParams.get('pc_rate') || '';
        if ($('hoursPerWeek')) $('hoursPerWeek').value = urlParams.get('pc_hours') || '';
        if ($('overtimeHours')) $('overtimeHours').value = urlParams.get('pc_ot') || '';
        if ($('doubleTimeHours')) $('doubleTimeHours').value = urlParams.get('pc_dt') || '';
    } else {
        setMode('annual');
        if ($('annualSalary')) $('annualSalary').value = urlParams.get('pc_salary') || '';
    }
    
    if (urlParams.has('pc_freq') && config) {
        var freq = parseInt(urlParams.get('pc_freq'));
        var validFreqs = config.STATUTORY_LIMITS && config.STATUTORY_LIMITS.VALID_PAY_FREQUENCIES;
        if (validFreqs && validFreqs.indexOf(freq) !== -1) {
            if ($('payFrequency')) $('payFrequency').value = freq;
        }
    }
    if (urlParams.has('pc_status') && $('filingStatus')) {
        var allowedStatuses = config.VALID_FILING_STATUSES;
        var s = urlParams.get('pc_status');
        if (allowedStatuses.indexOf(s) !== -1) $('filingStatus').value = s;
    }
    if (urlParams.has('pc_bn') && $('bonusAmount')) $('bonusAmount').value = urlParams.get('pc_bn');
    if (urlParams.has('pc_btm') && $('bonusTaxMethod')) $('bonusTaxMethod').value = urlParams.get('pc_btm');
    if (urlParams.has('pc_deps') && $('dependents')) $('dependents').value = urlParams.get('pc_deps');
    
    if (urlParams.has('pc_mj') && $('multipleJobsCheckbox')) $('multipleJobsCheckbox').checked = urlParams.get('pc_mj') === '1';
    if (urlParams.has('pc_hs') && $('homeState')) {
        var requested = urlParams.get('pc_hs');
        var allowed = (config && config.state && config.state.reciprocityStates) ? config.state.reciprocityStates.map(function(rs){ return rs.slug; }) : [];
        if (/^[a-z0-9_-]+$/i.test(requested) && allowed.indexOf(requested) !== -1) {
            $('homeState').value = requested;
        }
    }
    if (urlParams.has('pc_es') && $('employerSizeOver25')) $('employerSizeOver25').checked = urlParams.get('pc_es') === '1';
    
    // Only auto‑calculate if there is actually salary data in the URL
    if (urlParams.has('pc_salary') || urlParams.has('pc_rate') || urlParams.has('pc_desired_net')) {
        calculate();
    } else {
        // Clear any stale results
        var rs = $('resultsSection');
        if (rs) rs.classList.remove('show');
    }
}

var clearHistoryConfirmFlag = false;
function clearAllHistory() {
    if (clearHistoryConfirmFlag) {
        localStorage.removeItem(getStorageKey());
        displaySavedCalculations();
        clearHistoryConfirmFlag = false;
        showCalcAlert('All history cleared successfully.', false);
    } else {
        clearHistoryConfirmFlag = true;
        showCalcAlert('Are you sure you want to clear all saved calculations? Click "Clear All History" again within 5 seconds to confirm.', true);
        setTimeout(function() {
            clearHistoryConfirmFlag = false;
        }, 5000);
    }
}

// ---- Main Actions ----
function calculate() {
    var config = getConfig();
    if (!config) { showCalcAlert('⚠ Config not loaded. Please refresh the page.', false); return; }
    
    var alertBox = $('calcAlert');
    if (alertBox) alertBox.style.display = 'none';

    var input = gatherInput();
    
    var homeStateEl = document.getElementById('homeState');
    if (homeStateEl && homeStateEl.value) {
        var homeSlug = homeStateEl.value;
        var pluginUrl = document.getElementById('calculatorRoot') ? document.getElementById('calculatorRoot').getAttribute('data-plugin-url') : null;
        if (!pluginUrl) pluginUrl = '/wp-content/plugins/paycheck-calculator/';
        var cached = _homeStateConfigCache[homeSlug];
        if (cached !== undefined) {
            if (cached) input._homeStateConfig = cached;
        } else {
            _loadHomeStateConfig(homeSlug, pluginUrl, function(cfg) {
                if (cfg) input._homeStateConfig = cfg;
                // Re-run calculate now that the home state config has arrived (only if user has not changed inputs)
                calculate();
            });
            return;
        }
    }

    lastCalcInput = JSON.parse(JSON.stringify(input)); // Store explicitly calculated state
    
    if (currentMode === 'reverse') {
        var desiredNet = getVal('desiredNetPay');
        if (desiredNet <= 0) { showCalcAlert('⚠ Please enter a valid desired net pay.', true); return; }
        var netFreq = parseInt(getStr('desiredNetFrequency')) || 12;
        var desiredAnnualNet = desiredNet * netFreq;
        
        var reverseResult = PaycheckEngine.calculateGrossFromNet(desiredAnnualNet, input, config);
        input.annualSalary = reverseResult.gross;
        input._cliffWarning = reverseResult.cliffWarning;
    } else {
        if (input.annualSalary <= 0 && input.oneOffOTPay <= 0) { showCalcAlert('⚠ Please enter a valid salary.', true); return; }
    }
    
    var result;
    try {
        // Inject home state config into input for runtime.js reciprocity handling
        if (input._homeStateConfig) {
            input.homeStateConfig = input._homeStateConfig;
        }
        result = PaycheckEngine.calculatePaycheck(input, config);
    } catch (err) {
        console.error(err);
        showCalcAlert('⚠ Calculation aborted: ' + err.message + '. Please review your inputs.', false);
        return;
    }
    
    // Mathematical Guardrail: Detect negative Net Pay, Tax Cliffs, or IRS Uncollected Taxes
    var warning = $('warningMessage');
    if (warning) {
        var warnings = result.warnings ? result.warnings.slice() : [];
        if (result.uncollectedTaxPerPay > 0.005) {
            warnings.push('&#9888; <b>IRS Warning:</b> Cash is insufficient to cover all taxes (likely due to high tips). <b>' + formatCurrency(result.uncollectedTaxPerPay) + '</b> in taxes remain uncollected this period. You may owe this to the IRS at year-end.');
        }
        if (input.posttaxDeductions > 0 && result.posttaxPerPay < input.posttaxDeductions) {
            warnings.push('&#9888; <b>Deduction Warning:</b> Your take-home pay was insufficient to cover your full post-tax deductions (e.g., garnishments). They have been proportionally reduced.');
        }
        if (result.netPerPay <= 0) {
            warnings.push('&#9888; Your deductions exceed your gross pay. Showing maximum compliant withholding.');
        }
        if (input._cliffWarning) {
            warnings.push('&#9888; <b>Tax Cliff Detected:</b> Exact desired net pay is mathematically impossible due to non-linear tax boundaries. Showing closest compliant match.');
        }

        warning.innerHTML = warnings.join('<br><br>');
        warning.style.display = warnings.length ? 'block' : 'none';
        
        // Multi-warning styling
        if (warnings.length > 0) {
            var isError = result.uncollectedTaxPerPay > 0 || result.netPerPay <= 0;
            warning.style.backgroundColor = isError ? '#fee2e2' : '#fef3c7';
            warning.style.color = isError ? '#991b1b' : '#92400e';
            warning.style.borderColor = isError ? '#ef4444' : '#f59e0b';
        }
    }

    displayResults(result, input);
    var ss = $('saveSection'); 
    if(ss) ss.style.display = '';
    
    updateURLParams(input);
    updateSimulator(result, input);
}

function resetForm() {
    // Clear every field explicitly (no form.reset() – it only covered the advance panel)
    var fields = [
        'annualSalary', 'hourlyWage', 'hoursPerWeek', 'overtimeHours', 'overtimeRate',
        'doubleTimeHours', 'bonusAmount', 'commissionAmount', 'cashTips',
        'pretaxRetirement', 'pretaxHealth', 'pretaxCommuter',
        'extraFederal', 'extraState', 'ytdGross', 'ytdFicaWages',
        'nonResidentAllocation', 'w4OtherIncomeAnnual', 'w4DeductionsAnnual',
        'ytd401k'
    ];
    fields.forEach(function(id) {
        var el = document.getElementById(id);
        if (el) {
            if (el.type === 'checkbox') el.checked = false;
            else if (el.tagName === 'SELECT') el.selectedIndex = 0;
            else el.value = '';
        }
    });
    if ($('filingStatus')) {
        var cfg = getConfig();
        var firstValidStatus = (cfg && cfg.VALID_FILING_STATUSES && cfg.VALID_FILING_STATUSES[0]) || 'single';
        $('filingStatus').value = firstValidStatus;
    }
    if ($('dependents')) $('dependents').value = '0';
    if ($('localResidency')) $('localResidency').value = 'resident';
    if ($('bonusTaxMethod')) $('bonusTaxMethod').value = 'aggregate';
    if ($('bonusFrequency')) $('bonusFrequency').value = 'recurring';
    if ($('cashTipsFrequency')) $('cashTipsFrequency').value = 'recurring';
    if ($('overtimeFrequency')) $('overtimeFrequency').value = 'every_paycheck';
    if ($('payFrequency')) $('payFrequency').selectedIndex = 0;
    if ($('desiredNetPay')) $('desiredNetPay').value = '';
    if ($('desiredNetFrequency')) $('desiredNetFrequency').value = '12';
    if ($('exemptSS')) $('exemptSS').checked = false;
    if ($('exemptMedicare')) $('exemptMedicare').checked = false;
    if ($('exemptState')) $('exemptState').checked = false;
    if ($('employerSizeOver25')) $('employerSizeOver25').checked = false;
    if ($('multipleJobsCheckbox')) $('multipleJobsCheckbox').checked = false;
    if ($('homeState')) $('homeState').selectedIndex = 0;

    var ytdContainer = $('ytdAdditionalContainer');
    if (ytdContainer) {
        var ytdInputs = ytdContainer.querySelectorAll('input[type="number"]');
        ytdInputs.forEach(function(inp) { inp.value = ''; });
    }

    var posttax = $('posttaxDeductions');
    if (posttax) {
        posttax.innerHTML = '<div class="deduction-row"><input type="text" placeholder="Union Dues" class="deduction-name"><input type="number" placeholder="50" min="0" step="10" class="deduction-amount"><button type="button" class="btn-remove">×</button></div>';
    }

    if ($('resultsSection')) $('resultsSection').classList.remove('show');
    if ($('saveSection')) $('saveSection').style.display = 'none';
    if ($('calcAlert')) $('calcAlert').style.display = 'none';

    // VISUAL FEEDBACK
    var btn = $('resetBtn');
    if (btn) {
        var oldText = btn.innerHTML;
        btn.innerHTML = '✅ Form Cleared!';
        btn.style.backgroundColor = '#10b981';
        btn.style.color = '#fff';
        btn.style.borderColor = '#10b981';
        setTimeout(function() {
            btn.innerHTML = oldText;
            btn.style.backgroundColor = '';
            btn.style.color = '';
            btn.style.borderColor = '';
        }, 2000);
    }
    
    window.scrollTo({top: 0, behavior: 'smooth'});
    window.history.replaceState(null, '', window.location.pathname);
    displaySavedCalculations();
}

function initTitle() {
    var config = getConfig();
    if (config && config.stateName) $('calcTitle').textContent = config.stateName + ' Paycheck Calculator';
    if (config && config.year) {
        var badge = $('taxYearBadge');
        if (badge) badge.textContent = 'Tax Year ' + config.year;
    }
    
    // Build pay frequency dropdown from JSON
    var pfSelect = $('payFrequency');
    if (pfSelect && config.STATUTORY_LIMITS && config.STATUTORY_LIMITS.VALID_PAY_FREQUENCIES) {
        var labels = (config.STATUTORY_LIMITS.PAY_FREQUENCY_LABELS) || {};
        pfSelect.innerHTML = '';
        config.STATUTORY_LIMITS.VALID_PAY_FREQUENCIES.forEach(function(freq) {
            var opt = document.createElement('option');
            opt.value = freq;
            opt.textContent = labels[freq] || (freq + ' pays/yr');
            pfSelect.appendChild(opt);
        });
    }
    
    var fsSelect = $('filingStatus');
    var statuses = config.FILING_STATUSES_LABELED;
    if (!statuses || !statuses.length) {
        throw new Error('FATAL: FILING_STATUSES_LABELED missing from config JSON.');
    }
    if (fsSelect) {
        fsSelect.innerHTML = statuses.map(function(s){
            return '<option value="' + escAttr(s.value) + '">' + escHTML(s.label) + '</option>';
        }).join('');
        // Pre-select first valid filing status from config
        if (config.VALID_FILING_STATUSES && config.VALID_FILING_STATUSES.length > 0) {
            fsSelect.value = config.VALID_FILING_STATUSES[0];
        }
    }
    
    // ----- Reciprocity: Home State selector -----
    var homeStateGroup = document.getElementById('homeStateGroup');
    if (config.state && config.state.reciprocityStates && config.state.reciprocityStates.length > 0) {
        if (!homeStateGroup) {
            // Create the dropdown group dynamically
            var taxCard = document.querySelector('#filingStatus').closest('.form-grid');
            if (taxCard) {
                var group = document.createElement('div');
                group.className = 'form-group';
                group.id = 'homeStateGroup';
                group.innerHTML = '<label for="homeState">Home State (Reciprocity) <span class="tooltip-inline" tabindex="0" aria-label="If you live in a different state with a tax reciprocity agreement, select it here." data-tooltip="If you live in a different state with a tax reciprocity agreement, select it here.">?</span></label><select id="homeState" class="form-control"><option value="">Same as Work State</option></select>';
                taxCard.appendChild(group);
            }
        }
        var hs = document.getElementById('homeState');
        if (hs && config.state.reciprocityStates) {
            config.state.reciprocityStates.forEach(function(rs) {
                var opt = document.createElement('option');
                opt.value = rs.slug;
                opt.textContent = rs.name;
                hs.appendChild(opt);
            });
        }
    }
    
    // Update bonus tax method label with actual supplemental rate
    var suppRate = (config.FEDERAL_SUPPLEMENTAL.lowRate) * 100;
    var holder = document.getElementById('suppRateHolder');
    if (holder) holder.textContent = suppRate.toFixed(0);

    // Inject the rate directly into the option text (browsers strip spans from options)
    var suppOption = document.querySelector('#bonusTaxMethod option[value="supplemental"]');
    if (suppOption) suppOption.textContent = 'Tax: Flat ' + suppRate.toFixed(0) + '%';

    var bonusTooltip = document.querySelector('#tt-bonusTaxMethod');
    if (bonusTooltip) {
        var rate = (config.FEDERAL_SUPPLEMENTAL.lowRate) * 100;
        bonusTooltip.setAttribute('data-tooltip', 'Aggregate: added to salary; Supplemental: flat ' + rate.toFixed(0) + '%');
        if (bonusTooltip.getAttribute('aria-label') === 'tooltip') bonusTooltip.setAttribute('aria-label', bonusTooltip.getAttribute('data-tooltip'));
    }

    // Phase 4: Conditional UI unhiding for Employer Size
    var showEmployerSize = false;
    var container = $('ytdAdditionalContainer');
    var html = '';
    if (config && config.state && config.state.additionalTaxes) {
        config.state.additionalTaxes.forEach(function(t) {
            if (t.calculationMethod === 'conditional_tier' && t.conditionKey === 'employerSizeOver25') {
                showEmployerSize = true;
            }
            // Add input for YTD amount
            html += '<div class="form-group">' +
                    '<label for="ytd_' + escAttr(t.name) + '">' +
                    'Year-to-date ' + escHTML(t.name) + ' ($)' +
                    '<span class="tooltip-inline" tabindex="0" data-tooltip="Total ' + escAttr(t.name) + ' withheld this year.">?</span>' +
                    '</label>' +
                    '<div class="input-with-icon">' +
                    '<span class="input-icon">$</span>' +
                    '<input type="number" id="ytd_' + escAttr(t.name) + '" class="form-control" placeholder="0" min="0" step="10">' +
                    '</div>' +
                    '</div>';
        });
    }
    if (container) container.innerHTML = html;
    
    var esc = $('employerSizeContainer');
    if (esc) esc.style.display = showEmployerSize ? 'flex' : 'none';

    // Hide city residency fields when no local taxes are defined
    var hasLocalTaxes = config && config.locals && config.locals.length > 0;
    var hasNonFlatDollarLocal = hasLocalTaxes && config.locals.some(function(l) { return l.calculationMethod !== 'flat_dollar_annual'; });
    var lrGroup = $('localResidencyGroup');
    var naGroup = $('nonResidentAllocationGroup');
    var showLocality = hasNonFlatDollarLocal;
    if (lrGroup) lrGroup.style.display = showLocality ? 'block' : 'none';
    if (naGroup) naGroup.style.display = showLocality ? 'block' : 'none';
}

function bindClick(id, fn) {
    var el = $(id); if (el) el.addEventListener('click', fn);
}

// ---- Initialization Function ----
function initAll() {
    initTitle();

    // Auto-Set Default Mode from WordPress Shortcode Attribute
    var wrapper = $('calculatorRoot');
    if (wrapper && wrapper.hasAttribute('data-default-mode')) {
        var defaultMode = wrapper.getAttribute('data-default-mode');
        if (['annual', 'hourly', 'reverse'].indexOf(defaultMode) !== -1) {
            setMode(defaultMode);
        }
    }
    
    // Pre-select filing status from shortcode attribute (if provided)
    var defaultFiling = wrapper.getAttribute('data-default-filing');
    if (defaultFiling && $('filingStatus')) {
        var filingSelect = $('filingStatus');
        // Ensure the value exists in the options (dropdown already built by initTitle)
        if (filingSelect.querySelector('option[value="' + defaultFiling + '"]')) {
            filingSelect.value = defaultFiling;
        }
    }

    // Pre-select pay frequency from shortcode attribute (if provided)
    var defaultFrequency = wrapper.getAttribute('data-default-frequency');
    if (defaultFrequency && $('payFrequency')) {
        var freqSelect = $('payFrequency');
        if (freqSelect.querySelector('option[value="' + defaultFrequency + '"]')) {
            freqSelect.value = defaultFrequency;
        }
    }
    
    // Accessibility: Trap focus inside active modals
    document.addEventListener('keydown', function(e) {
        // Close modals on Escape
        if (e.key === 'Escape') {
            var allModals = document.querySelectorAll('.modal-overlay');
            for (var i = 0; i < allModals.length; i++) {
                if (allModals[i].classList.contains('show')) {
                    allModals[i].classList.remove('show');
                    // Return focus to the button that opened the modal
                    if (allModals[i]._opener) allModals[i]._opener.focus();
                }
            }
            return;
        }
        // Tab trap inside modals (existing logic)
        if (e.key === 'Tab') {
            var activeModal = document.querySelector('.modal-overlay.show .modal-content');
            if (activeModal) {
                var focusableElements = activeModal.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
                var firstElement = focusableElements[0];
                var lastElement = focusableElements[focusableElements.length - 1];

                if (e.shiftKey && document.activeElement === firstElement) {
                    lastElement.focus(); e.preventDefault();
                } else if (!e.shiftKey && document.activeElement === lastElement) {
                    firstElement.focus(); e.preventDefault();
                }
            }
        }
    });
    displaySavedCalculations();

    // Progressive Disclosure logic for Frequency Buttons
    document.querySelectorAll('.btn-edit-freq').forEach(function(btn) {
        btn.addEventListener('click', function(e) {
            e.preventDefault();
            var targetId = this.getAttribute('data-target');
            var targetEl = document.getElementById(targetId);
            if (targetEl) {
                targetEl.style.display = (targetEl.style.display === 'none' || targetEl.style.display === '') ? 'block' : 'none';
            }
        });
    });

    bindClick('toggleAnnual', function () { setMode('annual'); });
    bindClick('toggleHourly', function () { setMode('hourly'); });
    bindClick('toggleReverse', function () { setMode('reverse'); });
    bindClick('advancedToggle', toggleAdvancedOptions);
    bindClick('addPosttaxBtn', function () { addDeductionRow('posttaxDeductions'); });

    document.addEventListener('click', function (e) {
        if (e.target.classList.contains('btn-remove')) removeDeductionRow(e.target);
        if (e.target.classList.contains('modal-overlay')) e.target.classList.remove('show');
    });

    bindClick('calculateBtn', calculate);
    bindClick('resetBtn', resetForm);
    bindClick('shareResultsBtn', shareResults);
    bindClick('printPaystubBtn', function() { window.print(); });
    bindClick('downloadPdfBtn', downloadPDF);
    bindClick('exportCsvBtn', downloadCSV);
    bindClick('saveCalcBtn', saveCalculation);
    bindClick('clearHistoryBtn', clearAllHistory);

    // CSP‑safe delegated handler for saved calculation buttons
    var savedList = $('savedCalculationsList');
    if (savedList) {
        savedList.addEventListener('click', function(e) {
            var btn = e.target.closest('button');
            if (!btn) return;
            var action = btn.getAttribute('data-pc-action');
            var index = parseInt(btn.getAttribute('data-pc-index'), 10);
            if (action === 'load') window.pcLoadCalculation(index);
            else if (action === 'delete') window.pcDeleteCalculation(index);
        });
    }

    bindClick('yearlyProjectionBtn', function() { $('projectionModal')._opener = this; $('projectionModal').classList.add('show'); });
    bindClick('closeProjectionBtn', function() { $('projectionModal').classList.remove('show'); });
    bindClick('calcProjectionBtn', function() {
        var years = parseInt($('projectionYears').value) || 1;
        var netText = $('netPayAnnual').textContent || '$0';
        var netVal = parseFloat(netText.replace(/[$,]/g, '')) || 0;
        $('projectionAmount').textContent = formatCurrency(netVal * years);
        $('projectionResult').style.display = '';
    });

    bindClick('compareJobBtn', function() { 
        if (!$('resultsSection').classList.contains('show')) {
            showCalcAlert('⚠ Please calculate your current job (Job A) first.', true);
            return;
        }
        $('compareModal')._opener = this;
        $('compareModal').classList.add('show'); 
    });
    bindClick('closeCompareBtn', function() { $('compareModal').classList.remove('show'); });
    bindClick('runComparisonBtn', compareJobs);
    if ($('compareSalaryB')) $('compareSalaryB').addEventListener('input', formatInputAsCurrency);

    bindClick('w4AssistantBtn', function() { 
        updateW4Assistant();
        $('w4Modal')._opener = this;
        $('w4Modal').classList.add('show'); 
    });
    bindClick('closeW4Btn', function() { $('w4Modal').classList.remove('show'); });

    // Restore state from URL if present
    loadFromURL();

    // Bind real-time formatting
    if ($('annualSalary')) $('annualSalary').addEventListener('input', formatInputAsCurrency);
    if ($('hourlyWage')) $('hourlyWage').addEventListener('input', formatInputAsCurrency);
    if ($('pretaxRetirement')) $('pretaxRetirement').addEventListener('input', formatInputAsCurrency);
    if ($('pretaxHealth')) $('pretaxHealth').addEventListener('input', formatInputAsCurrency);
    if ($('pretaxCommuter')) $('pretaxCommuter').addEventListener('input', formatInputAsCurrency);

    // Bind Simulator Slider
    if ($('simSlider')) {
        var rafPending = false;
        $('simSlider').addEventListener('input', function() {
            if (!rafPending) {
                rafPending = true;
                requestAnimationFrame(function() {
                    var input = gatherInput();
                    var config = getConfig();
                    if (currentMode === 'reverse') {
                        var desiredNet = getVal('desiredNetPay');
                        var netFreq = parseInt(getStr('desiredNetFrequency')) || 12;
                        var reverseResult = PaycheckEngine.calculateGrossFromNet(desiredNet * netFreq, input, config);
                        input.annualSalary = reverseResult.gross;
                    }
                    var result = PaycheckEngine.calculatePaycheck(input, config);
                    updateSimulator(result, input);
                    rafPending = false;
                });
            }
        });
    }

    // Block I: Upgrade generic tooltip aria-labels to their actual content for screen readers
    document.querySelectorAll('.tooltip-inline[aria-label="tooltip"]').forEach(function(tt) {
        if (tt.hasAttribute('data-tooltip')) {
            tt.setAttribute('aria-label', tt.getAttribute('data-tooltip'));
        }
    });

    // Touch‑friendly tooltips
    document.querySelectorAll('.tooltip-inline').forEach(function(tt){
        tt.addEventListener('click', function(e){
            e.preventDefault();
            var was = this.classList.toggle('tooltip-active');
            // dismiss other tooltips
            document.querySelectorAll('.tooltip-inline').forEach(function(t){
                if (t !== tt) t.classList.remove('tooltip-active');
            });
        });
    });
    // Click outside to dismiss
    document.addEventListener('click', function(e){
        if (!e.target.closest('.tooltip-inline')) {
            document.querySelectorAll('.tooltip-inline').forEach(function(t){ t.classList.remove('tooltip-active'); });
        }
    });

    // Block J: Set role="group" on button groups for accessibility
    document.querySelectorAll('.button-group').forEach(function(g){ g.setAttribute('role', 'group'); });
}

/**
 * Tax Savings Simulator: Real-time projection of pre-tax savings.
 */
function updateSimulator(baseResult, baseInput) {
    var simSlider = $('simSlider');
    if (!simSlider) return;

    var extraContribution = parseFloat(simSlider.value) || 0;
    $('simSliderVal').textContent = formatCurrency(extraContribution);
    $('simExtra').textContent = formatCurrency(extraContribution);

    // Deep copy input and add simulation contribution to Retirement/401k
    var simInput = JSON.parse(JSON.stringify(baseInput));
    simInput.pretaxRetirement += extraContribution;

    // Calculate new scenario
    var config = getConfig();
    var newResult = PaycheckEngine.calculatePaycheck(simInput, config);

    // Calculate tax savings (Difference in total tax per pay)
    var taxSaved = baseResult.totalTaxPerPay - newResult.totalTaxPerPay;

    // Update UI
    $('simTaxSaved').textContent = formatCurrency(Math.max(0, taxSaved));

    var max401k = config.STATUTORY_LIMITS.MAX_401K_ANNUAL;
if (!baseInput.payFrequency) { return; }
var payFreq = baseInput.payFrequency;
    if ((simInput.pretaxRetirement || 0) * payFreq > max401k) {
        $('simTaxSaved').textContent += ' (401(k) cap reached – actual tax saved may be lower)';
    }

    $('simNewNet').textContent = formatCurrency(newResult.netPerPay);
}

/**
 * Job Comparator Logic
 */
function compareJobs() {
    var salaryB = getVal('compareSalaryB');
    if (salaryB <= 0) { showCalcAlert('⚠ Please enter a valid salary for Job B.', true); return; }

    var config = getConfig();
    if (!lastCalcInput) { showCalcAlert('⚠ Please calculate your current job first.', true); return; }
    var inputA = JSON.parse(JSON.stringify(lastCalcInput)); // STRICT UX FIX: Read from explicitly calculated state
    
    // If in reverse mode, Job A salary is the one we just calculated
    if (currentMode === 'reverse') {
        var desiredNet = getVal('desiredNetPay');
        var netFreq = parseInt(getStr('desiredNetFrequency')) || 12;
        var reverseResult = PaycheckEngine.calculateGrossFromNet(desiredNet * netFreq, inputA, config);
        inputA.annualSalary = reverseResult.gross;
    }

    var resultA = PaycheckEngine.calculatePaycheck(inputA, config);
    
    // Job B setup (Copy Job A inputs but change salary)
    var inputB = JSON.parse(JSON.stringify(inputA));
    inputB.annualSalary = salaryB;
    
    // UX FIX: Sanitize variable pay to compare clean baselines
    inputB.bonus = 0; 
    inputB.commission = 0; 
    inputB.oneOffOTPay = 0;
    inputB.cashTips = 0; 
    inputB.oneOffHours = 0;
    inputB.bonusTaxMethod = 'aggregate'; inputB.bonusFrequency = 'recurring';
    
    // RECONCILIATION FIX: Reset YTD history for Job B to compare true baseline annual earning potential
    inputB.ytdGross = 0; 
    inputB.ytdFicaWages = 0; 
    inputB.ytd401k = 0; 
    // ytdAdditional is a dynamic map for per-tax YTD carryover (e.g., CA SDI, WA Cares).
    // It is designed for API/advanced integration and is not populated through the current UI.
    inputB.ytdAdditional = {};
    
    inputB.hoursPerWeek = 40;
    inputB.overtimeHours = 0;
    inputB.doubleTimeHours = 0;
    inputB.overtimeFrequency = 'every_paycheck';
    inputB.recurringHoursPerWeek = 40;
    inputB.totalHoursPerPay = 40 * (52 / (inputB.payFrequency || 26));
    inputB.cashTipsFrequency = 'recurring';
    inputB.multipleJobs = false;
    inputB.homeStateConfig = null;
    inputB.homeStateSlug = '';
    inputB.hourlyWage = 0;
    inputB.mode = 'annual';

    var resultB = PaycheckEngine.calculatePaycheck(inputB, config);

    // Generate Comparison Table
    var deltaNet = resultB.netAnnual - resultA.netAnnual;
    var deltaFedTax = resultB.federalTaxAnnual - resultA.federalTaxAnnual;

    var html = '<table class="compare-table">' +
        '<thead><tr><th>Metric (Annual)</th><th>Job A (Current)</th><th>Job B (New)</th><th>Delta</th></tr></thead>' +
        '<tbody>' +
            '<tr><td>Gross Salary</td><td>' + formatCurrency(resultA.grossAnnual) + '</td><td>' + formatCurrency(resultB.grossAnnual) + '</td><td>' + formatDelta(resultB.grossAnnual - resultA.grossAnnual) + '</td></tr>' +
            '<tr><td>Federal Tax</td><td>' + formatCurrency(resultA.federalTaxAnnual) + '</td><td>' + formatCurrency(resultB.federalTaxAnnual) + '</td><td class="' + (deltaFedTax > 0 ? 'delta-neg' : 'delta-pos') + '">' + formatDelta(-deltaFedTax) + '</td></tr>' +
            '<tr><td>State Tax</td><td>' + formatCurrency(resultA.stateTaxAnnual) + '</td><td>' + formatCurrency(resultB.stateTaxAnnual) + '</td><td class="' + (resultB.stateTaxAnnual > resultA.stateTaxAnnual ? 'delta-neg' : 'delta-pos') + '">' + formatDelta(resultA.stateTaxAnnual - resultB.stateTaxAnnual) + '</td></tr>' +
            '<tr><td>Social Security</td><td class="text-danger">-' + formatCurrency(resultA.ssTaxAnnual) + '</td><td class="text-danger">-' + formatCurrency(resultB.ssTaxAnnual) + '</td><td>' + formatDelta(resultA.ssTaxAnnual - resultB.ssTaxAnnual) + '</td></tr>' +
            '<tr><td>Medicare</td><td class="text-danger">-' + formatCurrency(resultA.medicareAnnual) + '</td><td class="text-danger">-' + formatCurrency(resultB.medicareAnnual) + '</td><td>' + formatDelta(resultA.medicareAnnual - resultB.medicareAnnual) + '</td></tr>';
            
    var addTaxA = 0; if (resultA.additionalTaxes) resultA.additionalTaxes.forEach(function(t){ addTaxA += t.amountAnnual; });
    var addTaxB = 0; if (resultB.additionalTaxes) resultB.additionalTaxes.forEach(function(t){ addTaxB += t.amountAnnual; });
    var totalLocalAddlA = (resultA.localTaxAnnual || 0) + addTaxA;
    var totalLocalAddlB = (resultB.localTaxAnnual || 0) + addTaxB;

    html += '<tr><td>Local & Addl. Taxes</td><td class="text-danger">-' + formatCurrency(totalLocalAddlA) + '</td><td class="text-danger">-' + formatCurrency(totalLocalAddlB) + '</td><td>' + formatDelta(totalLocalAddlA - totalLocalAddlB) + '</td></tr>' +
            '<tr class="highlight-row"><td>Take-Home Pay</td><td>' + formatCurrency(resultA.netAnnual) + '</td><td>' + formatCurrency(resultB.netAnnual) + '</td><td class="' + (deltaNet >= 0 ? 'delta-pos' : 'delta-neg') + '">' + formatDelta(deltaNet) + '</td></tr>' +
        '</tbody></table>';

    $('compareResults').innerHTML = html;
}

function formatDelta(val) {
    var sign = val >= 0 ? '+' : '-';
    return sign + formatCurrency(Math.abs(val));
}

/**
 * W-4 Form Assistant Logic
 */
function updateW4Assistant() {
    var input = gatherInput();
    var config = getConfig();
    
    // Step 1(c): Filing Status
    var statusMap = {};
    config.FILING_STATUSES_LABELED.forEach(function(s) { statusMap[s.value] = s.label; });
    $('w4FilingStatus').textContent = statusMap[input.filingStatus];

    // Step 3: Dependents
    var dependentAmount = config.DEPENDENT_CREDIT;
    var totalCredit = (parseInt(input.dependents) || 0) * dependentAmount;
    $('w4Dependents').textContent = formatCurrency(totalCredit);
    if ($('w4DepAmountText')) $('w4DepAmountText').textContent = formatCurrency(dependentAmount);

    // Step 4(c): Extra Withholding
    var extraFed = parseFloat(input.extraFederal) || 0;
    $('w4ExtraFederal').textContent = formatCurrency(extraFed);
    
    $('w4OtherIncome').textContent = formatCurrency(parseFloat(input.w4OtherIncomeAnnual) || 0);
    if ($('w4DeductionsUI')) $('w4DeductionsUI').textContent = formatCurrency(parseFloat(input.w4DeductionsAnnual) || 0);
}

// ---- Safe Boot Sequence for WordPress/Elementor ----
if (document.readyState === 'loading') {
    // Document is still loading, safe to wait for the event
    document.addEventListener('DOMContentLoaded', initAll);
} else {
    // DOMContentLoaded has ALREADY fired (late enqueue), run immediately
    initAll();
}

})();


