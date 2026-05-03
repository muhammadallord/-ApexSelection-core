const data = window.HW_DATA;

const categoryLabels = {
  Books: "كتب",
  Clothes: "ملابس",
  Electronics: "إلكترونيات",
  "Home Appliances": "أجهزة منزلية",
  Perfumes: "عطور",
  Sports: "رياضة",
  Toys: "ألعاب",
};

const palette = ["#0b7a75", "#c98b2c", "#326c9f", "#b5475d", "#4f7d3a", "#7a5c99", "#606c38"];
const productsById = new Map(data.products.map((product) => [Number(product.product_id), normalizeProduct(product)]));
const usersById = new Map(data.users.map((user) => [Number(user.user_id), user]));
const ratingsByUser = groupBy(data.ratings, "user_id");
const behaviorByUser = groupBy(data.behavior, "user_id");
const categories = [...new Set(data.products.map((product) => product.category))].sort();

const controls = {
  userSelect: document.querySelector("#userSelect"),
  recommendationCount: document.querySelector("#recommendationCount"),
  populationSize: document.querySelector("#populationSize"),
  generationCount: document.querySelector("#generationCount"),
  mutationRate: document.querySelector("#mutationRate"),
  runButton: document.querySelector("#runButton"),
};

const output = {
  populationValue: document.querySelector("#populationValue"),
  generationValue: document.querySelector("#generationValue"),
  mutationValue: document.querySelector("#mutationValue"),
  userProfile: document.querySelector("#userProfile"),
  recommendationsList: document.querySelector("#recommendationsList"),
  runStatus: document.querySelector("#runStatus"),
  fitnessMetric: document.querySelector("#fitnessMetric"),
  categoryCanvas: document.querySelector("#categoryCanvas"),
  fitnessCanvas: document.querySelector("#fitnessCanvas"),
};

let lastResult = null;

function normalizeProduct(product) {
  return {
    product_id: Number(product.product_id),
    category: product.category,
    price: Number(product.price),
  };
}

function groupBy(rows, key) {
  return rows.reduce((groups, row) => {
    const groupKey = Number(row[key]);
    if (!groups.has(groupKey)) groups.set(groupKey, []);
    groups.get(groupKey).push(row);
    return groups;
  }, new Map());
}

function seededRandom(seed) {
  let state = seed % 2147483647;
  if (state <= 0) state += 2147483646;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
}

function pickWeighted(items, scoreMap, random) {
  const weights = items.map((item) => Math.max(0.05, scoreMap.get(item.product_id) || 0.05));
  const total = weights.reduce((sum, value) => sum + value, 0);
  let cursor = random() * total;
  for (let i = 0; i < items.length; i += 1) {
    cursor -= weights[i];
    if (cursor <= 0) return items[i];
  }
  return items[items.length - 1];
}

function buildUserModel(userId) {
  const ratings = ratingsByUser.get(userId) || [];
  const behavior = behaviorByUser.get(userId) || [];
  const categoryScore = new Map(categories.map((category) => [category, 0]));
  const productScore = new Map();
  const purchased = new Set();
  const touched = new Set();
  const prices = [];

  for (const row of ratings) {
    const product = productsById.get(Number(row.product_id));
    if (!product) continue;
    const ratingWeight = Number(row.rating) / 5;
    categoryScore.set(product.category, (categoryScore.get(product.category) || 0) + ratingWeight * 1.15);
    productScore.set(product.product_id, (productScore.get(product.product_id) || 0) + ratingWeight);
    touched.add(product.product_id);
    prices.push(product.price);
  }

  for (const row of behavior) {
    const product = productsById.get(Number(row.product_id));
    if (!product) continue;
    const viewed = Number(row.viewed);
    const clicked = Number(row.clicked);
    const bought = Number(row.purchased);
    const implicit = viewed * 0.2 + clicked * 0.65 + bought * 1.6;
    categoryScore.set(product.category, (categoryScore.get(product.category) || 0) + implicit);
    productScore.set(product.product_id, (productScore.get(product.product_id) || 0) + implicit);
    touched.add(product.product_id);
    if (bought) purchased.add(product.product_id);
    if (implicit > 0) prices.push(product.price);
  }

  const maxCategory = Math.max(...categoryScore.values(), 1);
  for (const category of categories) {
    categoryScore.set(category, categoryScore.get(category) / maxCategory);
  }

  const averagePrice = prices.length ? prices.reduce((sum, price) => sum + price, 0) / prices.length : 982;
  return { ratings, behavior, categoryScore, productScore, purchased, touched, averagePrice };
}

function productAffinity(product, model) {
  const categoryFit = model.categoryScore.get(product.category) || 0;
  const directFit = model.productScore.get(product.product_id) || 0;
  const priceDistance = Math.abs(product.price - model.averagePrice) / 2000;
  const novelty = model.touched.has(product.product_id) ? 0.04 : 0.18;
  const purchasedPenalty = model.purchased.has(product.product_id) ? -0.9 : 0;
  return categoryFit * 1.8 + directFit * 0.55 + (1 - priceDistance) * 0.45 + novelty + purchasedPenalty;
}

function createChromosome(count, candidates, scoreMap, random) {
  const selected = [];
  const used = new Set();
  while (selected.length < count && used.size < candidates.length) {
    const product = pickWeighted(candidates, scoreMap, random);
    if (!used.has(product.product_id)) {
      selected.push(product.product_id);
      used.add(product.product_id);
    }
  }
  return selected;
}

function fitness(chromosome, model) {
  const seen = new Set();
  const categorySet = new Set();
  let value = 0;
  for (const productId of chromosome) {
    const product = productsById.get(productId);
    if (!product) continue;
    if (seen.has(productId)) value -= 1.2;
    seen.add(productId);
    categorySet.add(product.category);
    value += productAffinity(product, model);
  }
  const diversity = categorySet.size / Math.max(1, chromosome.length);
  return value / Math.max(1, chromosome.length) + diversity * 0.75;
}

function tournament(population, scores, random) {
  let winnerIndex = Math.floor(random() * population.length);
  for (let i = 0; i < 2; i += 1) {
    const contender = Math.floor(random() * population.length);
    if (scores[contender] > scores[winnerIndex]) winnerIndex = contender;
  }
  return population[winnerIndex];
}

function crossover(parentA, parentB, count, random) {
  const pivot = Math.max(1, Math.floor(random() * count));
  const child = [...parentA.slice(0, pivot)];
  for (const productId of parentB) {
    if (child.length >= count) break;
    if (!child.includes(productId)) child.push(productId);
  }
  return child;
}

function mutate(chromosome, candidates, scoreMap, rate, random) {
  const child = [...chromosome];
  const used = new Set(child);
  for (let i = 0; i < child.length; i += 1) {
    if (random() > rate) continue;
    let replacement = pickWeighted(candidates, scoreMap, random);
    let attempts = 0;
    while (used.has(replacement.product_id) && attempts < 20) {
      replacement = pickWeighted(candidates, scoreMap, random);
      attempts += 1;
    }
    used.delete(child[i]);
    child[i] = replacement.product_id;
    used.add(replacement.product_id);
  }
  return child;
}

function runGeneticRecommendation(userId, options) {
  const random = seededRandom(userId * 7919 + options.generations * 31 + options.populationSize);
  const model = buildUserModel(userId);
  const candidates = data.products
    .map(normalizeProduct)
    .filter((product) => !model.purchased.has(product.product_id));
  const scoreMap = new Map(candidates.map((product) => [product.product_id, Math.max(0.01, productAffinity(product, model))]));
  let population = Array.from({ length: options.populationSize }, () =>
    createChromosome(options.count, candidates, scoreMap, random),
  );
  const history = [];
  let best = population[0];
  let bestScore = fitness(best, model);

  for (let generation = 0; generation < options.generations; generation += 1) {
    const scores = population.map((chromosome) => fitness(chromosome, model));
    const generationBest = Math.max(...scores);
    const generationBestIndex = scores.indexOf(generationBest);
    if (generationBest > bestScore) {
      bestScore = generationBest;
      best = population[generationBestIndex];
    }
    history.push(bestScore);

    const next = [best];
    while (next.length < population.length) {
      const parentA = tournament(population, scores, random);
      const parentB = tournament(population, scores, random);
      const child = mutate(
        crossover(parentA, parentB, options.count, random),
        candidates,
        scoreMap,
        options.mutationRate,
        random,
      );
      next.push(child);
    }
    population = next;
  }

  return {
    best,
    bestScore,
    history,
    model,
    recommendations: best.map((productId) => {
      const product = productsById.get(productId);
      return { ...product, score: productAffinity(product, model) };
    }),
  };
}

function formatMoney(value) {
  return new Intl.NumberFormat("ar", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value);
}

function renderProfile(userId, model) {
  const user = usersById.get(userId);
  const topCategory = [...model.categoryScore.entries()].sort((a, b) => b[1] - a[1])[0];
  output.userProfile.innerHTML = `
    <dt>رقم المستخدم</dt><dd>${user.user_id}</dd>
    <dt>العمر</dt><dd>${user.age}</dd>
    <dt>الدولة</dt><dd>${user.country}</dd>
    <dt>تقييمات</dt><dd>${model.ratings.length}</dd>
    <dt>سلوكيات</dt><dd>${model.behavior.length}</dd>
    <dt>الفئة الأقرب</dt><dd>${categoryLabels[topCategory[0]] || topCategory[0]}</dd>
  `;
}

function renderRecommendations(result) {
  output.recommendationsList.innerHTML = result.recommendations
    .map((product, index) => {
      const label = categoryLabels[product.category] || product.category;
      return `
        <article class="product-row">
          <div class="rank">${index + 1}</div>
          <div>
            <h3>${label} - منتج ${product.product_id}</h3>
            <p>الفئة: ${label} | السعر: ${formatMoney(product.price)}</p>
          </div>
          <div class="score">${product.score.toFixed(2)}</div>
        </article>
      `;
    })
    .join("");
}

function drawBars(canvas, entries) {
  const ctx = canvas.getContext("2d");
  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth * ratio;
  const height = canvas.clientHeight * ratio;
  canvas.width = width;
  canvas.height = height;
  ctx.scale(ratio, ratio);
  ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);

  const max = Math.max(...entries.map((entry) => entry[1]), 1);
  const chartWidth = canvas.clientWidth - 34;
  const barHeight = 20;
  const gap = 13;
  ctx.font = "13px Segoe UI, Tahoma, Arial";
  entries.forEach(([category, value], index) => {
    const y = 18 + index * (barHeight + gap);
    const barWidth = (value / max) * chartWidth;
    ctx.fillStyle = palette[index % palette.length];
    ctx.fillRect(0, y, barWidth, barHeight);
    ctx.fillStyle = "#17211f";
    ctx.textAlign = "right";
    ctx.fillText(`${categoryLabels[category] || category} ${(value * 100).toFixed(0)}%`, canvas.clientWidth - 2, y + 15);
  });
}

function drawLine(canvas, values) {
  const ctx = canvas.getContext("2d");
  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth * ratio;
  const height = canvas.clientHeight * ratio;
  canvas.width = width;
  canvas.height = height;
  ctx.scale(ratio, ratio);
  ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);

  const padding = 28;
  const usableWidth = canvas.clientWidth - padding * 2;
  const usableHeight = canvas.clientHeight - padding * 2;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = Math.max(0.01, max - min);

  ctx.strokeStyle = "#dbe4e1";
  ctx.lineWidth = 1;
  for (let i = 0; i < 4; i += 1) {
    const y = padding + (usableHeight / 3) * i;
    ctx.beginPath();
    ctx.moveTo(padding, y);
    ctx.lineTo(canvas.clientWidth - padding, y);
    ctx.stroke();
  }

  ctx.strokeStyle = "#0b7a75";
  ctx.lineWidth = 3;
  ctx.beginPath();
  values.forEach((value, index) => {
    const x = padding + (index / Math.max(1, values.length - 1)) * usableWidth;
    const y = padding + usableHeight - ((value - min) / range) * usableHeight;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  ctx.fillStyle = "#17211f";
  ctx.font = "13px Segoe UI, Tahoma, Arial";
  ctx.textAlign = "right";
  ctx.fillText(`أفضل ملاءمة: ${max.toFixed(3)}`, canvas.clientWidth - padding, 20);
}

function run() {
  const userId = Number(controls.userSelect.value);
  const options = {
    count: Number(controls.recommendationCount.value),
    populationSize: Number(controls.populationSize.value),
    generations: Number(controls.generationCount.value),
    mutationRate: Number(controls.mutationRate.value) / 100,
  };
  controls.runButton.disabled = true;
  output.runStatus.textContent = "يعمل...";
  window.setTimeout(() => {
    const result = runGeneticRecommendation(userId, options);
    lastResult = result;
    renderProfile(userId, result.model);
    renderRecommendations(result);
    drawBars(output.categoryCanvas, [...result.model.categoryScore.entries()].sort((a, b) => b[1] - a[1]));
    drawLine(output.fitnessCanvas, result.history);
    output.fitnessMetric.textContent = result.bestScore.toFixed(3);
    output.runStatus.textContent = "تم التحسين";
    controls.runButton.disabled = false;
  }, 20);
}

function init() {
  for (const user of data.users) {
    const option = document.createElement("option");
    option.value = user.user_id;
    option.textContent = `مستخدم ${user.user_id} - ${user.country}`;
    controls.userSelect.append(option);
  }
  document.querySelector("#usersMetric").textContent = data.users.length.toLocaleString("ar");
  document.querySelector("#productsMetric").textContent = data.products.length.toLocaleString("ar");
  document.querySelector("#eventsMetric").textContent = data.behavior.length.toLocaleString("ar");

  controls.populationSize.addEventListener("input", () => {
    output.populationValue.textContent = controls.populationSize.value;
  });
  controls.generationCount.addEventListener("input", () => {
    output.generationValue.textContent = controls.generationCount.value;
  });
  controls.mutationRate.addEventListener("input", () => {
    output.mutationValue.textContent = `${controls.mutationRate.value}%`;
  });
  controls.userSelect.addEventListener("change", run);
  controls.runButton.addEventListener("click", run);
  window.addEventListener("resize", () => {
    if (!lastResult) return;
    drawBars(output.categoryCanvas, [...lastResult.model.categoryScore.entries()].sort((a, b) => b[1] - a[1]));
    drawLine(output.fitnessCanvas, lastResult.history);
  });
  controls.userSelect.value = data.users[0].user_id;
  run();
}

init();
