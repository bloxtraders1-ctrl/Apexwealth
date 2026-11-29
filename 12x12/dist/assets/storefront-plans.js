import {percentageOfCents, tiers} from '/tiers.js';
import {referralRates, rememberReferral} from '/referral.js';

rememberReferral();
const lang = document.documentElement.lang.slice(0, 2);
const labelsByLocale = {
 en: {plan:'Plan', rate:'Credit per payday', term:'Term', limit:'Investment range', direct:'Funded direct referrals',
  open:'View plan', paydays:'paydays', credits:'Total plan credits', principal:'Principal at maturity',
  included:'Included in credits', valid:'Enter an amount within the plan range.'},
 fr: {plan:'Plan', rate:'Crédit par jour de versement', term:'Durée', limit:'Montant investi', direct:'Filleuls directs ayant investi',
  open:'Voir le plan', paydays:'jours de versement', credits:'Total des crédits', principal:'Capital à échéance',
  included:'Inclus dans les crédits', valid:'Saisissez un montant dans les limites du plan.'},
 zh: {plan:'计划', rate:'每个派息日的收益率', term:'期限', limit:'投资金额', direct:'已投资的直接推荐人数',
  open:'查看计划', paydays:'个派息日', credits:'计划收益总额', principal:'到期本金',
  included:'已包含在收益中', valid:'请输入计划范围内的金额。'}
};
const labels = labelsByLocale[lang] || labelsByLocale.en;
const currency = new Intl.NumberFormat(lang, {style:'currency', currency:'USD', currencyDisplay:'narrowSymbol'});
const money = cents => currency.format(cents / 100);
const whole = new Intl.NumberFormat(lang, {style:'currency', currency:'USD', currencyDisplay:'narrowSymbol', maximumFractionDigits:0});
const planName = tier => labels.plan + ' ' + tier.id;
const range = tier => whole.format(tier.min) + '–' + whole.format(tier.max);
const term = tier => tier.days + ' ' + labels.paydays;
const rate = tier => tier.rate + '%';

for (const node of document.querySelectorAll('[data-plan-summary]')) {
 const [name, key] = node.dataset.planSummary.split(':');
 const tier = name === 'first' ? tiers[0] : tiers.at(-1);
 node.textContent = {rate: rate(tier), term: term(tier), range: range(tier), count: tiers.length}[key];
}
for (const node of document.querySelectorAll('[data-referral-rate]')) {
 node.textContent = referralRates[node.dataset.referralRate] + '%';
}

for (const grid of document.querySelectorAll('[data-replica-plans]')) {
 const template = grid.querySelector('template');
 for (const tier of tiers) {
  const card = template.content.cloneNode(true);
  const values = {name: planName(tier), rate: rate(tier), term: term(tier), range: range(tier), direct: tier.referrals};
  for (const node of card.querySelectorAll('[data-plan-field]')) node.textContent = values[node.dataset.planField];
  for (const node of card.querySelectorAll('[data-plan-label]')) node.textContent = labels[node.dataset.planLabel];
  const open = card.querySelector('a');
  open.href = '/plan?invest=' + tier.id + '#plan-' + tier.id;
  open.querySelector('.button__text').textContent = labels.open + ' ' + tier.id;
  grid.append(card);
 }
}
const calculator = document.querySelector('[data-replica-calculator]');
if (calculator) {
 const plan = calculator.elements.plan;
 const amount = calculator.elements.amount;
 const slider = calculator.elements.slider;
 const feedback = calculator.querySelector('[role="status"]');
 const outputs = Object.fromEntries([...calculator.querySelectorAll('[data-plan-result]')].map(node => [node.dataset.planResult, node]));
 let separate = null;

 for (const tier of tiers) plan.add(new Option(planName(tier) + ' · ' + rate(tier), tier.id));
 const selected = () => tiers.find(tier => String(tier.id) === plan.value);
 function render() {
  const tier = selected();
  const valid = amount.checkValidity();
  const cents = Math.round(Number(amount.value) * 100);
  const daily = percentageOfCents(cents, tier.rate);
  const principal = separate === null ? '—' : separate ? money(cents) : labels.included;
  feedback.textContent = valid ? '' : labels.valid;
  outputs.daily.textContent = valid ? money(daily) : '—';
  outputs.credits.textContent = valid ? money(daily * tier.days) : '—';
  outputs.principal.textContent = valid ? principal : '—';
  outputs.term.textContent = term(tier);
  if (valid) slider.value = amount.value;
  calculator.querySelector('[data-calculator-open]').href = '/plan?invest=' + tier.id + '#plan-' + tier.id;
 }
 function selectPlan() {
  const tier = selected();
  for (const input of [amount, slider]) {
   input.min = tier.min;
   input.max = tier.max;
  }
  amount.value = Math.max(tier.min, Math.min(tier.max, Number(amount.value))).toFixed(2);
  calculator.querySelector('[data-plans-range]').textContent = range(tier);
  render();
 }
 calculator.addEventListener('submit', event => event.preventDefault());
 plan.addEventListener('change', selectPlan);
 amount.addEventListener('input', render);
 slider.addEventListener('input', () => { amount.value = Number(slider.value).toFixed(2); render(); });
 selectPlan();
 fetch('/config.json').then(response => {
  if (!response.ok) return;
  return response.json().then(config => {
   separate = config.separatePrincipal !== false;
   render();
  });
 }).catch(() => {});
}

