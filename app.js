/* BuyLow — salvage-vehicle "buy low" evaluator.
   Built for buyers WITHOUT mechanic knowledge: shop prices are the default,
   and the tool lends them a mechanic's judgment. Skill toggles remain for
   repairers who want to see their edge priced.
   Core math is pure and testable in Node; UI wiring runs only in a browser.
   All figures are estimates. See README.md for assumptions. */
(function (global) {
  'use strict';

  /* ---------- Damage model ----------
     parts: [low, high] USD, used/aftermarket parts in most cases.
     hours: [low, high] labor hours.
     skill: which user skill zeroes the cash labor cost (null = anyone
     willing can do it; still shop-priced if the user pays a shop for all).
     plain: what this really means, for a non-mechanic.
     danger: 'high' | 'caution' | null — beginner danger flag.
     checks: what to look at in person before bidding. */
  var DAMAGE = {
    front: {
      label: 'Front-end collision', parts: [800, 2500], hours: [10, 25], skill: 'body',
      plain: 'Bumper, hood, lights, radiator — and possibly the frame rails behind them. The hidden part is what costs.',
      danger: 'caution',
      checks: [
        'Frame rails straight? Look for wrinkles or kinks in the metal behind the bumper — bent rails are structural',
        'Radiator or A/C condenser crushed or leaking?',
        'Airbags deployed? Split covers on the steering wheel or dash mean yes, and they are not cheap'
      ]
    },
    rear: {
      label: 'Rear-end collision', parts: [600, 1800], hours: [8, 20], skill: 'body',
      plain: 'Bumper and trunk area. Looks simple, but the trunk floor and rear frame can be pushed in where you can\'t see it.',
      danger: 'caution',
      checks: [
        'Lift the trunk carpet — is the floor buckled or the spare-tire well pushed in?',
        'Trunk lid and rear doors open, close, and line up evenly?'
      ]
    },
    side: {
      label: 'Side damage', parts: [700, 2200], hours: [10, 24], skill: 'body',
      plain: 'Doors and fenders are the easy part. If the post between the doors (the pillar) is bent, that is structural — title and safety trouble.',
      danger: 'caution',
      checks: [
        'Door gaps even all around? Doors open and close clean, or do they rub and sag?',
        'Pillar between the doors bent or creased? That is structural — walk away',
        'Side airbags deployed? Look at the seat sides and headliner'
      ]
    },
    flood: {
      label: 'Flood', parts: [500, 3000], hours: [15, 40], skill: 'electrical',
      plain: 'Water got into wiring, connectors, and computers. Corrosion causes electrical gremlins that come back for years. This is the one that keeps biting.',
      danger: 'high',
      checks: [
        'Mud, silt, or a waterline under the seats, in the trunk, or in the glovebox?',
        'Smell the carpet — musty means water sat in it',
        'Test everything electrical: windows, locks, lights, dash warnings. One dead thing hints at ten more'
      ]
    },
    hail: {
      label: 'Hail', parts: [200, 800], hours: [6, 20], skill: 'body',
      plain: 'Dents everywhere, but usually just cosmetic. One of the safer salvage buys if the paint isn\'t cracked.',
      danger: null,
      checks: [
        'Paint cracked inside the dents? Cracked paint rusts',
        'Windshield or other glass cracked?'
      ]
    },
    engine: {
      label: 'Mechanical / engine', parts: [600, 3500], hours: [8, 30], skill: 'engine',
      plain: 'It may not run, or may run badly. Until a mechanic opens it up, nobody knows if it\'s a sensor or a whole engine.',
      danger: 'caution',
      checks: [
        'Does it start? Listen for knocking, watch for smoke',
        'Oil milky or coolant oily? Either one means fluids are mixing where they shouldn\'t',
        'Why was it parked? No straight answer is an answer'
      ]
    },
    transmission: {
      label: 'Transmission', parts: [800, 3000], hours: [6, 16], skill: 'engine',
      plain: 'Gears slipping, not shifting, or not moving at all. Transmissions are rarely a cheap fix at a shop.',
      danger: 'caution',
      checks: [
        'Does it actually move in Drive and Reverse?',
        'Transmission fluid black or burnt-smelling? That unit is done'
      ]
    },
    ev: {
      label: 'EV battery / hybrid', parts: [400, 4000], hours: [4, 14], skill: 'ev',
      plain: 'The big battery pack. Shops often quote a whole new pack; specialists fix single modules for far less. That gap is the whole deal.',
      danger: 'high',
      checks: [
        'Dash showing charge and range? A dead pack shows nothing',
        'High-voltage warning lights on?',
        'Orange cables are high voltage — look, never touch'
      ]
    },
    electrical: {
      label: 'Electrical', parts: [150, 900], hours: [4, 16], skill: 'electrical',
      plain: 'Wiring, sensors, or computer problems. Parts can be cheap; finding the fault is what you pay for by the hour.',
      danger: null,
      checks: [
        'Count the dash warning lights — each one is a bill until proven otherwise',
        'Test windows, locks, lights, horn, and A/C'
      ]
    },
    interior: {
      label: 'Interior', parts: [200, 1000], hours: [3, 10], skill: null,
      plain: 'Seats, carpet, trim, headliner. Mostly bolt-in work — the friendliest damage on this list.',
      danger: null,
      checks: [
        'Airbags or seatbelt pretensioners fired? Check seat sides and belt buckles',
        'Water stains or smells inside? That points back to flood'
      ]
    },
    theft: {
      label: 'Theft recovery', parts: [100, 700], hours: [2, 8], skill: 'electrical',
      plain: 'Stolen, then found. Often just a broken window, damaged ignition, and missing keys — but check what else they took.',
      danger: null,
      checks: [
        'Keys present? A new key plus programming is not cheap',
        'Ignition or steering column torn up?',
        'Catalytic converter still there? Look underneath — thieves take them'
      ]
    },
    cosmetic: {
      label: 'Minor cosmetic', parts: [50, 400], hours: [1, 6], skill: 'body',
      plain: 'Scratches, small dents, faded paint. Ugly, not broken — the safest money on the lot.',
      danger: null,
      checks: [
        'Overspray or mismatched paint? Signs of a cheap past repair hiding something'
      ]
    }
  };

  /* Checks that apply to every salvage car, whatever the damage. */
  var GENERIC_CHECKS = [
    'Title brand: salvage, rebuilt, or clean? It changes what the car resells for',
    'VIN plates match the paperwork (dash plate and door sticker)',
    'Odometer reading matches the listing',
    'Runs and drives, or stationary? Believe your eyes, not the listing'
  ];

  /* "None" first: paying a shop is the default path for our audience. */
  var SKILLS = {
    none: 'None — I pay a shop',
    body: 'Body / paint',
    engine: 'Engine / mechanical',
    electrical: 'Electrical',
    ev: 'EV battery / module work',
    welding: 'Welding / fabrication'
  };

  /* Baseline reconditioning on every salvage buy: fluids, filters,
     battery test/charge, detailing, bulbs, alignment check. */
  var RECON = { label: 'Baseline reconditioning', parts: [75, 250], hours: [2, 4], skill: null };

  /* ---------- Auction fees (Copart-style estimate) ----------
     Tiered buyer fee by hammer price, plus the usual fixed add-ons.
     Real schedules vary by auction, membership, and payment method —
     this is a planning estimate, labeled as such in the UI. */
  var BUYER_FEE_TIERS = [
    [100, 45], [200, 65], [300, 85], [400, 100], [500, 120], [600, 135],
    [700, 150], [800, 165], [900, 180], [1000, 195], [1200, 220],
    [1500, 250], [2000, 300], [2500, 340], [3000, 380], [4000, 450],
    [5000, 520], [6000, 580], [8000, 680], [10000, 760]
  ];

  function buyerFee(hammer) {
    if (hammer <= 0) return 0;
    for (var i = 0; i < BUYER_FEE_TIERS.length; i++) {
      if (hammer <= BUYER_FEE_TIERS[i][0]) return BUYER_FEE_TIERS[i][1];
    }
    return Math.round(hammer * 0.075);
  }

  function virtualBidFee(hammer) {
    if (hammer <= 0) return 0;
    if (hammer < 500) return 19;
    if (hammer < 1000) return 29;
    if (hammer < 3000) return 49;
    if (hammer < 5000) return 59;
    return 99;
  }

  function auctionFees(hammer) {
    if (hammer <= 0) return { buyer: 0, gate: 0, environmental: 0, virtual: 0, title: 0, total: 0 };
    var f = {
      buyer: buyerFee(hammer),
      gate: 79,           // gate fee
      environmental: 15,  // environmental fee
      virtual: virtualBidFee(hammer),
      title: 20           // title processing / mailing
    };
    f.total = f.buyer + f.gate + f.environmental + f.virtual + f.title;
    return f;
  }

  /* ---------- Transport ----------
     ship: local tow flat, then per-mile with a floor.
     self: your own trailer — fuel and wear only. */
  function transportCost(miles, mode) {
    miles = Math.max(0, miles || 0);
    if (miles === 0) return 0;
    if (mode === 'self') return Math.round(miles * 0.35);
    if (miles <= 30) return 95;
    return Math.round(Math.max(150, miles * 1.05));
  }

  function mid(range) { return (range[0] + range[1]) / 2; }

  /* ---------- Main computation ----------
     input: {
       resale, bid, damages: [keys], skills: [keys], miles,
       transportMode: 'ship'|'self', contingencyPct, shopRate,
       titleCost, auction: bool
     } */
  function compute(input) {
    var resale = Math.max(0, +input.resale || 0);
    var bid = Math.max(0, +input.bid || 0);
    var damages = (input.damages || []).filter(function (k) { return DAMAGE[k]; });
    var skills = input.skills || [];
    var paysShopForAll = skills.indexOf('none') !== -1 || skills.length === 0;
    var shopRate = Math.max(0, +input.shopRate || 0) || 125;
    var contingency = Math.min(50, Math.max(0, +input.contingencyPct || 0)) / 100;
    var titleCost = Math.max(0, +input.titleCost || 0);

    function laborIsFree(skill) {
      if (paysShopForAll) return false;
      if (skill === null) return true;               // anyone willing
      return skills.indexOf(skill) !== -1;
    }
    function laborCostFactor(skill) {
      if (laborIsFree(skill)) return 0;
      /* Welding/fabrication partially covers body structural work. */
      if (skill === 'body' && !paysShopForAll && skills.indexOf('welding') !== -1) return 0.5;
      return 1;
    }

    /* Shared teardown: each extra damage type overlaps labor a little. */
    var overlap = 1 - Math.min(0.20, 0.05 * Math.max(0, damages.length - 1));

    var items = damages.map(function (k) { return DAMAGE[k]; }).concat([RECON]);
    var partsLow = 0, partsHigh = 0;
    var laborLow = 0, laborHigh = 0;          // cash labor actually paid
    var shopLaborLow = 0, shopLaborHigh = 0;  // if a shop did everything
    var diyHoursLow = 0, diyHoursHigh = 0;    // your own hours

    items.forEach(function (d) {
      partsLow += d.parts[0]; partsHigh += d.parts[1];
      var factor = laborCostFactor(d.skill);
      laborLow  += d.hours[0] * overlap * shopRate * factor;
      laborHigh += d.hours[1] * overlap * shopRate * factor;
      shopLaborLow  += d.hours[0] * overlap * shopRate;
      shopLaborHigh += d.hours[1] * overlap * shopRate;
      if (factor < 1) {
        diyHoursLow  += d.hours[0] * overlap * (1 - factor);
        diyHoursHigh += d.hours[1] * overlap * (1 - factor);
      }
    });

    var repairLow  = (partsLow + laborLow) * (1 + contingency);
    var repairHigh = (partsHigh + laborHigh) * (1 + contingency);
    var repairMid = (repairLow + repairHigh) / 2;
    var contingencyLow = (partsLow + laborLow) * contingency;
    var contingencyHigh = (partsHigh + laborHigh) * contingency;

    var fees = input.auction ? auctionFees(bid) : { buyer: 0, gate: 0, environmental: 0, virtual: 0, title: 0, total: 0 };
    var transport = transportCost(+input.miles || 0, input.transportMode);

    var allInLow = bid + fees.total + transport + titleCost + repairLow;
    var allInHigh = bid + fees.total + transport + titleCost + repairHigh;
    var allInMid = (allInLow + allInHigh) / 2;

    var marginMid = resale - allInMid;
    var marginWorst = resale - allInHigh;
    var marginBest = resale - allInLow;
    var marginMidPct = resale > 0 ? marginMid / resale : 0;
    var marginWorstPct = resale > 0 ? marginWorst / resale : 0;

    /* Knowledge discount: shop labor you don't pay because you can do it.
       potentialSavings: what a repairer saves on this same car — i.e. who
       a non-mechanic is bidding against. */
    var shopLaborMid = mid([shopLaborLow, shopLaborHigh]);
    var knowledgeDiscount = Math.max(0, shopLaborMid - mid([laborLow, laborHigh]));
    var potentialSavings = shopLaborMid;

    /* Verdict — mechanic standing next to you, not a spreadsheet. */
    var verdict, verdictLabel;
    if (resale <= 0 || bid <= 0) {
      verdict = 'incomplete'; verdictLabel = 'Enter the numbers';
    } else if (marginMidPct >= 0.30 && marginWorst > 0) {
      verdict = 'strong'; verdictLabel = 'Strong buy — I\'d bid on this one';
    } else if (marginMidPct >= 0.12 && marginWorstPct >= -0.10) {
      verdict = 'fair'; verdictLabel = 'Fair — only at the right price';
    } else {
      verdict = 'walk'; verdictLabel = 'Walk away';
    }

    /* Max bid, solved backwards at mid-range repair cost.
       Fees depend on the hammer price, so binary-search it. */
    function allInAt(hammer) {
      var f = input.auction ? auctionFees(hammer).total : 0;
      return hammer + f + transport + titleCost + repairMid;
    }
    function maxBidForMargin(targetPct) {
      if (resale <= 0) return 0;
      var ceiling = resale * (1 - targetPct);
      if (allInAt(0) > ceiling) return 0;
      var lo = 0, hi = resale;
      for (var i = 0; i < 40; i++) {
        var m = (lo + hi) / 2;
        if (allInAt(m) <= ceiling) lo = m; else hi = m;
      }
      return Math.floor(lo / 25) * 25; // round down to a biddable increment
    }
    var maxBidBreakEven = maxBidForMargin(0);
    var maxBid25 = maxBidForMargin(0.25);

    /* Downside floor: junk / part-out value as a share of resale.
       EV packs part out well; flood cars part out poorly. */
    var floorPct = 0.08;
    if (damages.indexOf('ev') !== -1) floorPct = 0.15;
    if (damages.indexOf('flood') !== -1) floorPct = damages.indexOf('ev') !== -1 ? 0.06 : 0.05;
    var floorValue = resale * floorPct;
    var maxRealLoss = Math.max(0, allInMid - floorValue);

    return {
      resale: resale, bid: bid, damages: damages, paysShopForAll: paysShopForAll,
      partsLow: partsLow, partsHigh: partsHigh,
      laborLow: laborLow, laborHigh: laborHigh,
      shopLaborMid: shopLaborMid,
      diyHoursLow: diyHoursLow, diyHoursHigh: diyHoursHigh,
      contingencyLow: contingencyLow, contingencyHigh: contingencyHigh,
      fees: fees, transport: transport, titleCost: titleCost,
      repairLow: repairLow, repairHigh: repairHigh, repairMid: repairMid,
      allInLow: allInLow, allInMid: allInMid, allInHigh: allInHigh,
      marginMid: marginMid, marginWorst: marginWorst, marginBest: marginBest,
      marginMidPct: marginMidPct, marginWorstPct: marginWorstPct,
      knowledgeDiscount: knowledgeDiscount, potentialSavings: potentialSavings,
      verdict: verdict, verdictLabel: verdictLabel,
      maxBidBreakEven: maxBidBreakEven, maxBid25: maxBid25,
      floorPct: floorPct, floorValue: floorValue, maxRealLoss: maxRealLoss,
      overlap: overlap
    };
  }

  /* ---------- Plain-language reasons, mechanic's voice ---------- */
  function money(n) {
    var sign = n < 0 ? '-' : '';
    return sign + '$' + Math.round(Math.abs(n)).toLocaleString('en-US');
  }

  function reasons(input, r) {
    var out = [];
    var skills = input.skills || [];
    if (r.verdict === 'incomplete') {
      out.push('Add what it resells for fixed, and your bid — I\'ll call it like I see it.');
      return out;
    }
    if (r.knowledgeDiscount > 50) {
      out.push('Your own hands erase about ' + money(r.knowledgeDiscount) +
        ' of shop labor on this one. That\'s the discount the other bidders are paying for — you pocket it instead.');
    } else if (r.paysShopForAll && r.potentialSavings > 50) {
      out.push('At shop prices, labor alone runs about ' + money(r.potentialSavings) +
        ' on this car. A mechanic who does it himself skips most of that — he\'s who you\'re bidding against, ' +
        'so don\'t chase him past your ceiling.');
    }
    if (r.fees.total > 0) {
      out.push('Watch the fees: about ' + money(r.fees.total) +
        ' lands on top of your winning bid before you even tow it home. Bid the all-in number, not the hammer price.');
    }
    if (input.damages.indexOf('flood') !== -1) {
      out.push('Flood damage is the one that keeps biting — corrosion in the connectors means electrical ' +
        'problems for years. Without deep experience, my honest advice is walk away from flood cars.');
    }
    if (input.damages.indexOf('ev') !== -1) {
      if (skills.indexOf('ev') !== -1) {
        out.push('Module-level battery work is where shops quote whole-pack prices. Your edge is biggest right here.');
      } else {
        out.push('The battery is the whole ballgame on this one. A shop quoting a full pack replacement ' +
          'can erase the deal — get the pack\'s health checked before you bid.');
      }
    }
    if (r.verdict === 'strong') {
      out.push('Even if repairs come in at the high end, you still clear about ' + money(r.marginWorst) +
        '. That\'s real cushion, not hope.');
    } else if (r.verdict === 'fair') {
      out.push('Middle-of-the-road repairs leave you ' + Math.round(r.marginMidPct * 100) +
        '%. Workable — but one surprise and you\'re flipping it for free. Hold your ceiling.');
    } else {
      out.push('At middle-of-the-road repair costs you\'re at ' + Math.round(r.marginMidPct * 100) +
        '% margin — that\'s not a deal, that\'s a job you pay for. Let someone else learn this lesson.');
    }
    if (r.maxBid25 > 0 && r.bid > r.maxBid25) {
      out.push('Your ceiling is ' + money(r.maxBid25) + ' if you want a real 25% margin. ' +
        'You\'re already past it — every dollar over comes straight out of your pocket.');
    } else if (r.maxBid25 > 0) {
      out.push('Don\'t go past ' + money(r.maxBid25) + ' and this stays a 25%-margin deal. ' +
        'Decide that number now, while you\'re calm — auctions are built to make you forget it.');
    } else if (r.maxBidBreakEven > 0) {
      out.push('Break-even is ' + money(r.maxBidBreakEven) + ' and there\'s no room for a real margin at any bid. ' +
        'That tells you everything.');
    } else {
      out.push('Even if they gave you this car free, the repairs eat the resale. That tells you everything.');
    }
    out.push('If it goes sideways: parting it out or scrapping it gets roughly ' + money(r.floorValue) +
      ' back, so your worst-case exposure is about ' + money(r.maxRealLoss) + '. Know that number before you raise your hand.');
    return out;
  }

  /* In-person checklist for the selected damage, plus the always-checks. */
  function checklist(input) {
    var seen = {}, out = [];
    (input.damages || []).forEach(function (k) {
      if (!DAMAGE[k]) return;
      DAMAGE[k].checks.forEach(function (c) {
        if (!seen[c]) { seen[c] = true; out.push(c); }
      });
    });
    GENERIC_CHECKS.forEach(function (c) {
      if (!seen[c]) { seen[c] = true; out.push(c); }
    });
    return out;
  }

  /* ---------- Presets ----------
     Two shop-price scenarios for our audience, one with-skills scenario
     showing the repairer's edge on the same kind of car. */
  var PRESETS = [
    {
      name: 'Theft-recovery sedan',
      vehicle: '2021 Toyota Camry SE',
      resale: 16500, bid: 7200, auction: true,
      damages: ['theft', 'cosmetic', 'interior'],
      skills: ['none'],
      miles: 40, transportMode: 'ship'
    },
    {
      name: 'Flood truck',
      vehicle: '2019 Ford F-150 XLT',
      resale: 15000, bid: 6500, auction: true,
      damages: ['flood', 'interior', 'electrical'],
      skills: ['none'],
      miles: 120, transportMode: 'ship'
    },
    {
      name: 'EV, front-end hit (with repair skills)',
      vehicle: '2014 Nissan Leaf S',
      resale: 4500, bid: 500, auction: true,
      damages: ['front', 'cosmetic'],
      skills: ['body', 'electrical', 'ev'],
      miles: 25, transportMode: 'ship'
    }
  ];

  var api = {
    DAMAGE: DAMAGE, SKILLS: SKILLS, PRESETS: PRESETS, GENERIC_CHECKS: GENERIC_CHECKS,
    auctionFees: auctionFees, transportCost: transportCost,
    compute: compute, reasons: reasons, checklist: checklist, money: money
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.BuyLow = api;

  /* ================= Browser UI ================= */
  if (typeof document === 'undefined') return;

  function $(id) { return document.getElementById(id); }
  function num(id) { var v = parseFloat($(id).value); return isNaN(v) ? 0 : v; }

  function checkedValues(name) {
    var out = [];
    document.querySelectorAll('input[name="' + name + '"]:checked').forEach(function (el) { out.push(el.value); });
    return out;
  }
  function setChecked(name, values) {
    document.querySelectorAll('input[name="' + name + '"]').forEach(function (el) {
      el.checked = values.indexOf(el.value) !== -1;
    });
  }

  function readInput() {
    return {
      vehicle: $('vehicle').value.trim(),
      resale: num('resale'),
      bid: num('bid'),
      auction: $('auction').checked,
      damages: checkedValues('damage'),
      skills: checkedValues('skill'),
      miles: num('miles'),
      transportMode: $('transportMode').value,
      contingencyPct: num('contingency'),
      shopRate: num('shopRate'),
      titleCost: num('titleCost')
    };
  }

  function rangeText(low, high) {
    if (Math.round(low) === Math.round(high)) return money(low);
    return money(low) + ' – ' + money(high);
  }

  function renderDamageInfo(damages) {
    var wrap = $('damageInfo');
    wrap.innerHTML = '';
    damages.forEach(function (k) {
      var d = DAMAGE[k];
      var div = document.createElement('div');
      div.className = 'dmg-info' + (d.danger ? ' dmg-' + d.danger : '');
      var badge = d.danger === 'high' ? '<span class="badge-danger">Beginner danger</span>'
        : d.danger === 'caution' ? '<span class="badge-caution">Hidden-cost risk</span>' : '';
      div.innerHTML = '<strong></strong> ' + badge + '<p></p>';
      div.querySelector('strong').textContent = d.label + ':';
      div.querySelector('p').textContent = d.plain;
      wrap.appendChild(div);
    });
  }

  function render() {
    var input = readInput();
    $('contingencyOut').textContent = input.contingencyPct + '%';
    $('bidLabel').textContent = input.auction ? 'Your bid at auction ($)' : 'Asking price ($)';
    var r = compute(input);
    renderDamageInfo(input.damages);

    var banner = $('verdict');
    banner.className = 'verdict verdict-' + r.verdict;
    $('verdictLabel').textContent = r.verdictLabel;
    if (r.verdict === 'incomplete') {
      $('verdictSub').textContent = 'Resale value + bid, and I\'ll call it. Or tap an example above.';
      $('marginBig').textContent = '—';
      $('marginSub').textContent = '';
    } else {
      $('verdictSub').textContent =
        'All-in ' + rangeText(r.allInLow, r.allInHigh) + ' against ' + money(r.resale) + ' resale';
      $('marginBig').textContent = money(r.marginMid);
      $('marginSub').textContent =
        'expected margin · ' + Math.round(r.marginMidPct * 100) + '% of resale' +
        ' · worst case ' + money(r.marginWorst);
    }

    /* Range bar: all-in low–high segment vs resale tick */
    var scaleMax = Math.max(r.resale, r.allInHigh, 1) * 1.08;
    var seg = $('rangeSeg'), tick = $('rangeTick');
    seg.style.left = (r.allInLow / scaleMax * 100) + '%';
    seg.style.width = Math.max(1.5, (r.allInHigh - r.allInLow) / scaleMax * 100) + '%';
    seg.className = 'range-seg seg-' + r.verdict;
    tick.style.left = (r.resale / scaleMax * 100) + '%';
    $('rangeResaleLabel').textContent = 'Resale ' + money(r.resale);
    $('rangeAllInLabel').textContent = 'All-in ' + rangeText(r.allInLow, r.allInHigh);

    /* Breakdown */
    $('rowBid').textContent = money(r.bid);
    $('rowFees').textContent = input.auction ? money(r.fees.total) : '$0 (private sale)';
    $('feesDetail').textContent = input.auction && r.bid > 0
      ? 'buyer fee ' + money(r.fees.buyer) + ' · gate ' + money(r.fees.gate) +
        ' · online bid ' + money(r.fees.virtual) + ' · environmental ' + money(r.fees.environmental) +
        ' · title ' + money(r.fees.title) + ' (estimate)'
      : '';
    $('rowParts').textContent = rangeText(r.partsLow, r.partsHigh);
    $('rowLabor').textContent = rangeText(r.laborLow, r.laborHigh);
    $('laborDetail').textContent = r.diyHoursHigh > 0.5
      ? 'plus ~' + Math.round(r.diyHoursLow) + '–' + Math.round(r.diyHoursHigh) + ' hrs of your own time'
      : (r.paysShopForAll ? 'all at shop prices — that\'s the honest number' : '');
    $('rowContingency').textContent = rangeText(r.contingencyLow, r.contingencyHigh);
    $('rowTransport').textContent = money(r.transport);
    $('rowTitle').textContent = money(r.titleCost);
    $('rowAllIn').textContent = rangeText(r.allInLow, r.allInHigh);

    /* Knowledge callout — two voices:
       repairer: what you save. Non-mechanic: who you're bidding against. */
    var kd = $('knowledge');
    if (r.verdict !== 'incomplete' && r.knowledgeDiscount > 50) {
      kd.style.display = '';
      $('knowledgeCap').textContent = 'YOUR KNOWLEDGE DISCOUNT — shop labor you don\'t pay';
      $('knowledgeAmt').textContent = money(r.knowledgeDiscount);
      $('knowledgeSub').textContent = 'Other bidders price this fear in. You pocket it.';
    } else if (r.verdict !== 'incomplete' && r.paysShopForAll && r.potentialSavings > 50) {
      kd.style.display = '';
      $('knowledgeCap').textContent = 'WHO YOU\'RE BIDDING AGAINST';
      $('knowledgeAmt').textContent = money(r.potentialSavings);
      $('knowledgeSub').textContent =
        'That\'s the shop labor a mechanic skips by doing it himself. ' +
        'He can outbid you and still profit — so your ceiling matters more than your enthusiasm.';
    } else {
      kd.style.display = 'none';
    }

    /* Ceiling + floor */
    $('maxBid25').textContent = r.maxBid25 > 0 ? money(r.maxBid25) : '—';
    $('maxBidBE').textContent = r.maxBidBreakEven > 0 ? money(r.maxBidBreakEven) : '—';
    $('floorVal').textContent = r.resale > 0 ? money(r.floorValue) : '—';
    $('floorNote').textContent = r.resale > 0
      ? 'part-out/scrap ≈ ' + Math.round(r.floorPct * 100) + '% of resale · worst-case exposure ≈ ' + money(r.maxRealLoss)
      : '';

    /* Reasons */
    var list = $('reasons');
    list.innerHTML = '';
    reasons(input, r).forEach(function (text) {
      var li = document.createElement('li');
      li.textContent = text;
      list.appendChild(li);
    });

    /* In-person checklist */
    var cl = $('checklist');
    cl.innerHTML = '';
    checklist(input).forEach(function (text) {
      var li = document.createElement('li');
      li.textContent = text;
      cl.appendChild(li);
    });

    try { localStorage.setItem('buylow-input', JSON.stringify(input)); } catch (e) { /* offline/private mode */ }
    return { input: input, result: r };
  }

  function applyPreset(p, scroll) {
    $('vehicle').value = p.vehicle;
    $('resale').value = p.resale;
    $('bid').value = p.bid;
    $('auction').checked = p.auction;
    setChecked('damage', p.damages);
    setChecked('skill', p.skills);
    $('miles').value = p.miles;
    $('transportMode').value = p.transportMode;
    render();
    if (scroll) document.getElementById('results').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function restore() {
    try {
      var saved = JSON.parse(localStorage.getItem('buylow-input') || 'null');
      if (!saved) return false;
      $('vehicle').value = saved.vehicle || '';
      $('resale').value = saved.resale || '';
      $('bid').value = saved.bid || '';
      $('auction').checked = saved.auction !== false;
      setChecked('damage', saved.damages || []);
      setChecked('skill', (saved.skills && saved.skills.length) ? saved.skills : ['none']);
      $('miles').value = saved.miles != null ? saved.miles : 30;
      $('transportMode').value = saved.transportMode || 'ship';
      if (saved.contingencyPct != null) $('contingency').value = saved.contingencyPct;
      if (saved.shopRate) $('shopRate').value = saved.shopRate;
      if (saved.titleCost != null) $('titleCost').value = saved.titleCost;
      return true;
    } catch (e) { return false; }
  }

  function summaryText(input, r) {
    var lines = [];
    lines.push('BuyLow evaluation' + (input.vehicle ? ' — ' + input.vehicle : ''));
    lines.push('Verdict: ' + r.verdictLabel);
    lines.push('Resale after repair: ' + money(r.resale) + ' · Bid: ' + money(r.bid) +
      (input.auction ? ' (+ ~' + money(r.fees.total) + ' auction fees)' : ' (private sale)'));
    lines.push('All-in estimate: ' + rangeText(r.allInLow, r.allInHigh));
    lines.push('Expected margin: ' + money(r.marginMid) + ' (' + Math.round(r.marginMidPct * 100) + '%)' +
      ' · worst case ' + money(r.marginWorst));
    if (r.knowledgeDiscount > 50) lines.push('Knowledge discount (shop labor you skip): ~' + money(r.knowledgeDiscount));
    lines.push('Your ceiling (25% margin): ' + (r.maxBid25 > 0 ? money(r.maxBid25) : 'none') +
      ' · break-even ceiling: ' + (r.maxBidBreakEven > 0 ? money(r.maxBidBreakEven) : 'none'));
    lines.push('Downside floor (part-out/scrap): ~' + money(r.floorValue));
    lines.push('Estimates only — inspect before you bid.');
    return lines.join('\n');
  }

  document.addEventListener('DOMContentLoaded', function () {
    /* Build damage + skill pills from the model so they never drift. */
    var dmgWrap = $('damagePills');
    Object.keys(DAMAGE).forEach(function (k) {
      var label = document.createElement('label');
      label.className = 'pill';
      label.innerHTML = '<input type="checkbox" name="damage" value="' + k + '"><span>' + DAMAGE[k].label + '</span>';
      dmgWrap.appendChild(label);
    });
    var skillWrap = $('skillPills');
    Object.keys(SKILLS).forEach(function (k) {
      var label = document.createElement('label');
      label.className = 'pill';
      label.innerHTML = '<input type="checkbox" name="skill" value="' + k + '"><span>' + SKILLS[k] + '</span>';
      skillWrap.appendChild(label);
    });

    /* "None — I pay a shop" is exclusive, and it's the default. */
    skillWrap.addEventListener('change', function (e) {
      if (e.target.value === 'none' && e.target.checked) setChecked('skill', ['none']);
      else if (e.target.checked) {
        document.querySelector('input[name="skill"][value="none"]').checked = false;
      }
    });

    var presetWrap = $('presets');
    PRESETS.forEach(function (p) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'preset-btn';
      b.textContent = p.name;
      b.addEventListener('click', function () { applyPreset(p, true); });
      presetWrap.appendChild(b);
    });

    document.querySelectorAll('input, select').forEach(function (el) {
      el.addEventListener('input', render);
      el.addEventListener('change', render);
    });

    $('copyBtn').addEventListener('click', function () {
      var state = render();
      var text = summaryText(state.input, state.result);
      function done() { $('copyBtn').textContent = 'Copied ✓'; setTimeout(function () { $('copyBtn').textContent = 'Copy summary'; }, 1800); }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function () { fallback(); });
      } else fallback();
      function fallback() {
        var ta = document.createElement('textarea');
        ta.value = text; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); done(); } catch (e) { /* leave button as-is */ }
        document.body.removeChild(ta);
      }
    });

    if (!restore()) applyPreset(PRESETS[0], false);
    render();
  });
})(typeof window !== 'undefined' ? window : globalThis);
