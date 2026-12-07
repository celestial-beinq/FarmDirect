import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  FOOD_CONCERNS,
  GROWN_WITHOUT,
  SEASONS,
  SPOT_TIPS,
  VERIFY_STEPS,
  seasonFor,
} from '../../core/content';
import { IMAGES } from '../../core/data';
import { Icon, IconName } from '../../shared/icon';
import { PhotoPipe } from '../../shared/pipes';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * "Real Food Guide": why market food in Nigeria is often not what it seems,
 * how to spot it, and how FarmDirect checks the farms it sells from.
 */
@Component({
  selector: 'app-real-food',
  imports: [RouterLink, Icon, PhotoPipe],
  template: `
    <section class="rf-hero">
      <div class="container rf-hero__grid">
        <!-- Copy -->
        <div class="rf-hero__copy">
          <nav aria-label="Breadcrumb" class="rf-hero__crumbs">
            <a routerLink="/">Home</a> <span aria-hidden="true">/</span> Real Food Guide
          </nav>
          <h1>Is your food <em>really</em> what it looks like?</h1>
          <p class="rf-hero__lead">
            Here is what's happening to food on its way to Nigerian kitchens, how to spot it, and how
            to buy from farms you can trust.
          </p>

          <ul class="rf-hero__signs" aria-label="Common warning signs">
            @for (sign of signs; track sign.text) {
              <li>
                <span class="rf-hero__sign-icon"><app-icon [name]="sign.icon" [size]="16" /></span>
                {{ sign.text }}
              </li>
            }
          </ul>

          <div class="rf-hero__cta">
            <a routerLink="/crops" class="btn btn--lime btn--pill">
              Shop verified produce <app-icon name="arrow-right" [size]="18" />
            </a>
            <a [routerLink]="[]" fragment="spot" class="btn btn--pill rf-hero__ghost">
              How to spot fake food
            </a>
          </div>
        </div>

        <!-- Hero photo -->
        <div class="rf-hero__media">
          <figure class="rf-hero__photo">
            <img
              [src]="img.pepperHarvest | photo: 1000"
              alt="Farmer harvesting fresh colourful bell peppers into woven baskets in the field"
            />
          </figure>

          <div class="rf-hero__badge" aria-hidden="true">
            <app-icon name="shield" [size]="22" />
            <div>
              <strong>Verified farms only</strong>
              <span>Farm &amp; region on every item</span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- The problem -->
    <section class="section">
      <div class="container">
        <div class="section-head">
          <span class="eyebrow">The problem</span>
          <h2>What happens to food between the farm and your kitchen</h2>
          <p>
            Most farmers grow good food. The trouble starts on the long road through middlemen,
            warehouses and markets, where food is treated to look fresher, last longer or weigh
            more.
          </p>
        </div>
        <div class="concerns">
          @for (c of concerns; track c.title) {
            <article class="concern">
              <img [src]="c.image | photo: 700" alt="" loading="lazy" />
              <div class="concern__body">
                <span class="concern__icon"><app-icon [name]="c.icon" [size]="20" /></span>
                <h3>{{ c.title }}</h3>
                <p>{{ c.text }}</p>
                <p class="concern__answer">
                  <app-icon name="check" [size]="16" />
                  <span><strong>What we do:</strong> {{ c.answer }}</span>
                </p>
              </div>
            </article>
          }
        </div>
      </div>
    </section>

    <!-- How to spot it -->
    <section class="section section--tint" id="spot">
      <div class="container">
        <div class="section-head">
          <span class="eyebrow">At the market</span>
          <h2>How to spot the real thing</h2>
          <p>Simple checks you can do anywhere, using only your eyes, nose and hands.</p>
        </div>
        <div class="spot">
          <div class="spot__head" aria-hidden="true">
            <span>Food</span><span>Real & natural</span><span>Be careful if…</span>
          </div>
          @for (tip of tips; track tip.food) {
            <div class="spot__row">
              <h3>{{ tip.food }}</h3>
              <p class="spot__real">
                <span class="spot__label"><app-icon name="check" [size]="14" /> Real</span>
                {{ tip.real }}
              </p>
              <p class="spot__warn">
                <span class="spot__label"><app-icon name="info" [size]="14" /> Be careful</span>
                {{ tip.warning }}
              </p>
            </div>
          }
        </div>
        <p class="spot__note">
          These checks help, but they are not lab tests. The surest way to know is to buy from a
          farm you can trace.
        </p>
      </div>
    </section>

    <!-- How we verify -->
    <section class="section">
      <div class="container verify">
        <div class="verify__intro">
          <span class="eyebrow">Our answer</span>
          <h2>Every farm is checked before it sells a single basket</h2>
          <p>
            We don't buy from markets or middlemen. Every listing comes from a named farm that has
            passed these checks, and you can see the farm and region on every product.
          </p>
          <img [src]="img.farmerVerify | photo: 900" alt="Farmer in a straw hat inspecting freshly harvested green bell peppers in the field" loading="lazy" />
        </div>
        <ol class="verify__steps">
          @for (step of verify; track step.title; let i = $index) {
            <li>
              <span class="verify__num">{{ i + 1 }}</span>
              <div>
                <h3><app-icon [name]="step.icon" [size]="18" /> {{ step.title }}</h3>
                <p>{{ step.text }}</p>
              </div>
            </li>
          }
        </ol>
      </div>
    </section>

    <!-- Grown without -->
    <section class="without">
      <div class="container without__inner">
        <div>
          <span class="eyebrow eyebrow--light">The FarmDirect promise</span>
          <h2>Grown and raised without</h2>
        </div>
        <ul>
          @for (item of without; track item) {
            <li><app-icon name="close" [size]="16" /> {{ item }}</li>
          }
        </ul>
      </div>
    </section>

    <!-- Seasons -->
    <section class="section section--tint" id="seasons">
      <div class="container">
        <div class="section-head">
          <span class="eyebrow">Eat with the seasons</span>
          <h2>What's fresh in Nigeria, month by month</h2>
          <p>
            Food in season is cheaper and tastes better, and it doesn't need chemicals to bring it
            to market early. Seasons shift a little by region and year.
          </p>
        </div>
        <div class="seasons">
          @for (s of seasons; track s.name; let i = $index) {
            <article class="season" [class.is-now]="s === now">
              <img class="season__bg" [src]="s.image | photo: 700" alt="" loading="lazy" />
              <div class="season__scrim" aria-hidden="true"></div>

              <div class="season__badges">
                <span class="season__tag">{{ monthsLabel(s.months) }}</span>
                @if (s === now) {
                  <span class="season__tag season__tag--now">
                    <span class="season__dot" aria-hidden="true"></span>
                    In season now
                  </span>
                }
              </div>

              <div class="season__card">
                <div class="season__meta">
                  <span>Season 0{{ i + 1 }}</span>
                </div>
                <h3 class="season__title">{{ s.name }}</h3>
                <p class="season__note">{{ s.note }}</p>
                <div class="season__foods-marquee">
                  <div class="season__foods-track">
                    @for (pass of [0, 1]; track pass) {
                      <ul
                        class="season__foods"
                        [attr.aria-label]="pass === 0 ? 'Peak harvest in ' + s.name : null"
                        [attr.aria-hidden]="pass === 1 ? 'true' : null"
                      >
                        @for (food of s.foods; track food) {
                          <li>{{ food }}</li>
                        }
                      </ul>
                    }
                  </div>
                </div>
              </div>
            </article>
          }
        </div>
      </div>
    </section>

    <!-- CTA -->
    <section class="section">
      <div class="container cta">
        <img [src]="img.pepperSeller | photo: 900" alt="Trader selling bowls of fresh red peppers at a Nigerian market" loading="lazy" />
        <div>
          <h2>Ready to eat real food?</h2>
          <p>
            Order by Thursday and get produce harvested for you, delivered on Sunday from a farm you
            can name.
          </p>
          <div class="cta__buttons">
            <a routerLink="/crops" class="btn btn--primary btn--pill">Shop crops</a>
            <a routerLink="/livestock" class="btn btn--soft btn--pill">Buy livestock</a>
          </div>
        </div>
      </div>
    </section>
  `,
  styles: `
    h2 {
      font-size: clamp(1.6rem, 3.4vw, 2.3rem);
    }

    /* Hero: copy on a solid panel, photos beside it (never stretched behind text) */
    .rf-hero {
      position: relative;
      overflow: hidden;
      background:
        radial-gradient(circle at 85% 15%, rgba(207, 232, 110, 0.14), transparent 45%),
        radial-gradient(circle at 10% 100%, rgba(207, 232, 110, 0.08), transparent 40%),
        var(--green-900);
      color: var(--white);
    }

    .rf-hero__grid {
      display: grid;
      grid-template-columns: 1.05fr 1fr;
      gap: 56px;
      align-items: center;
      padding-top: 72px;
      padding-bottom: 80px;
    }

    .rf-hero__crumbs {
      display: flex;
      gap: 8px;
      font-size: 0.85rem;
      font-weight: 600;
      color: rgba(255, 255, 255, 0.6);
    }

    .rf-hero__crumbs a {
      color: rgba(255, 255, 255, 0.85);
    }

    .rf-hero__crumbs a:hover {
      color: var(--lime);
    }

    .rf-hero h1 {
      max-width: 13ch;
      margin: 18px 0 18px;
      font-size: clamp(2.3rem, 5.4vw, 4rem);
      line-height: 1.02;
      letter-spacing: -0.02em;
    }

    .rf-hero h1 em {
      position: relative;
      font-style: normal;
      color: var(--lime);
      white-space: nowrap;
    }

    /* Hand-drawn style underline under "really". */
    .rf-hero h1 em::after {
      content: '';
      position: absolute;
      left: 0;
      right: 0;
      bottom: -0.06em;
      height: 0.16em;
      border-radius: 999px;
      background: var(--lime);
      opacity: 0.35;
      transform: rotate(-1.5deg);
    }

    .rf-hero__lead {
      max-width: 46ch;
      font-size: 1.08rem;
      line-height: 1.6;
      color: rgba(255, 255, 255, 0.82);
    }

    .rf-hero__signs {
      display: grid;
      gap: 10px;
      margin: 26px 0 0;
      padding: 0;
      list-style: none;
    }

    .rf-hero__signs li {
      display: flex;
      align-items: center;
      gap: 12px;
      font-size: 0.95rem;
      color: rgba(255, 255, 255, 0.9);
    }

    .rf-hero__sign-icon {
      display: grid;
      place-items: center;
      flex: none;
      width: 30px;
      height: 30px;
      border-radius: 50%;
      background: var(--white);
      color: var(--green-900);
    }

    .rf-hero__cta {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-top: 32px;
    }

    .rf-hero__ghost {
      border: 1.5px solid rgba(255, 255, 255, 0.45);
      color: var(--white);
    }

    .rf-hero__ghost:hover {
      background: rgba(255, 255, 255, 0.08);
      border-color: var(--white);
    }

    /* Single hero photo with floating trust badge */
    .rf-hero__media {
      position: relative;
      height: 500px;
    }

    .rf-hero__photo {
      position: relative;
      width: 100%;
      height: 100%;
      margin: 0;
      overflow: hidden;
      border-radius: var(--radius-lg);
      background: var(--green-800);
    }

    .rf-hero__photo img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }

    .rf-hero__badge {
      position: absolute;
      left: -28px;
      bottom: 36px;
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 14px 18px;
      border-radius: var(--radius);
      background: var(--white);
      color: var(--ink);
      box-shadow: 0 18px 40px rgba(0, 0, 0, 0.25);
    }

    .rf-hero__badge app-icon {
      display: grid;
      place-items: center;
      width: 40px;
      height: 40px;
      border-radius: 50%;
      background: var(--lime);
      color: var(--green-900);
    }

    .rf-hero__badge strong {
      display: block;
      font-size: 0.92rem;
    }

    .rf-hero__badge span {
      font-size: 0.8rem;
      color: var(--muted);
    }

    @media (max-width: 960px) {
      .rf-hero__grid {
        grid-template-columns: 1fr;
        gap: 40px;
        padding-top: 48px;
        padding-bottom: 56px;
      }

      .rf-hero__media {
        height: 420px;
      }

      .rf-hero__badge {
        left: 16px;
        bottom: 16px;
      }
    }

    /* Concerns */
    .concerns {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 22px;
    }

    .concern {
      display: flex;
      flex-direction: column;
      background: var(--white);
      border: 1px solid var(--line);
      border-radius: var(--radius);
      overflow: hidden;
    }

    .concern img {
      width: 100%;
      aspect-ratio: 16 / 10;
      object-fit: cover;
    }

    .concern__body {
      position: relative;
      display: flex;
      flex-direction: column;
      flex: 1;
      padding: 26px 22px 22px;
    }

    .concern__icon {
      position: absolute;
      top: -20px;
      left: 22px;
      display: grid;
      place-items: center;
      width: 40px;
      height: 40px;
      border-radius: 50%;
      background: var(--green-900);
      color: var(--lime);
    }

    .concern h3 {
      font-size: 1.08rem;
      margin-bottom: 8px;
    }

    .concern p {
      color: #3c453e;
      font-size: 0.92rem;
    }

    .concern__answer {
      display: flex;
      gap: 8px;
      margin-top: auto;
      padding-top: 14px;
      border-top: 1px dashed var(--line);
      margin-block-start: 16px;
      color: var(--green-800) !important;
    }

    .concern__answer app-icon {
      margin-top: 3px;
      color: #4d7c0f;
    }

    /* Spot table */
    .spot {
      background: var(--white);
      border-radius: var(--radius);
      box-shadow: var(--shadow);
      overflow: hidden;
    }

    .spot__head,
    .spot__row {
      display: grid;
      grid-template-columns: 0.8fr 1.2fr 1.2fr;
      gap: 24px;
      padding: 18px 24px;
    }

    .spot__head {
      background: var(--green-900);
      color: var(--lime);
      font-family: var(--font-display);
      font-weight: 700;
      font-size: 0.85rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .spot__row + .spot__row {
      border-top: 1px solid var(--line);
    }

    .spot__row h3 {
      font-size: 1rem;
    }

    .spot__row p {
      font-size: 0.92rem;
      color: #3c453e;
    }

    .spot__label {
      display: none;
      align-items: center;
      gap: 5px;
      margin-bottom: 4px;
      font-size: 0.72rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .spot__real .spot__label {
      color: #3f6212;
    }

    .spot__warn .spot__label {
      color: var(--danger);
    }

    .spot__note {
      margin-top: 18px;
      text-align: center;
      font-size: 0.88rem;
      color: var(--muted);
    }

    /* Verify */
    .verify {
      display: grid;
      grid-template-columns: 1fr 1.1fr;
      gap: 56px;
      align-items: start;
    }

    .verify__intro h2 {
      margin: 14px 0 16px;
    }

    .verify__intro p {
      color: #3c453e;
      margin-bottom: 24px;
    }

    .verify__intro img {
      width: 100%;
      aspect-ratio: 1;
      object-fit: cover;
      object-position: center 25%;
      border-radius: var(--radius-lg);
    }

    .verify__steps {
      display: grid;
      gap: 14px;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .verify__steps li {
      display: flex;
      gap: 18px;
      padding: 20px 22px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--white);
    }

    .verify__num {
      display: grid;
      place-items: center;
      flex: none;
      width: 40px;
      height: 40px;
      border-radius: 50%;
      background: var(--lime);
      font-family: var(--font-display);
      font-weight: 800;
    }

    .verify__steps h3 {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 1.02rem;
      margin-bottom: 4px;
    }

    .verify__steps p {
      color: #3c453e;
      font-size: 0.92rem;
    }

    /* Grown without */
    .without {
      background: var(--green-900);
      color: var(--white);
      padding: 56px 0;
    }

    .without__inner {
      display: grid;
      grid-template-columns: 1fr 1.6fr;
      gap: 40px;
      align-items: center;
    }

    .eyebrow--light {
      border-color: var(--lime);
      color: var(--lime);
    }

    .without h2 {
      margin-top: 14px;
    }

    .without ul {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px 24px;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .without li {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 12px 0;
      border-bottom: 1px solid rgba(255, 255, 255, 0.12);
      font-weight: 500;
    }

    .without li app-icon {
      display: grid;
      place-items: center;
      flex: none;
      width: 26px;
      height: 26px;
      border-radius: 50%;
      background: var(--white);
      color: var(--green-900);
    }

    /* Seasons: full-photo cards with a floating white panel (same style as the produce cards) */
    .seasons {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 18px;
      align-items: stretch;
    }

    .season {
      position: relative;
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
      min-height: 300px;
      padding: 8px;
      border-radius: 18px;
      overflow: hidden;
      background: #f4f1ea;
      border: 1px solid rgba(0, 0, 0, 0.06);
      box-shadow: 0 4px 16px -4px rgba(0, 0, 0, 0.06);
      transition:
        transform 0.35s cubic-bezier(0.16, 1, 0.3, 1),
        box-shadow 0.35s cubic-bezier(0.16, 1, 0.3, 1),
        border-color 0.35s ease;
    }

    .season:hover {
      transform: translateY(-4px);
      box-shadow:
        0 16px 36px -10px rgba(18, 53, 36, 0.16),
        0 6px 14px rgba(0, 0, 0, 0.05);
      border-color: rgba(30, 86, 49, 0.2);
    }

    .season.is-now {
      border: 2px solid var(--lime);
      box-shadow: 0 18px 36px -12px rgba(18, 40, 26, 0.3);
    }

    .season__bg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      transition: transform 0.6s cubic-bezier(0.16, 1, 0.3, 1);
    }

    .season:hover .season__bg {
      transform: scale(1.06);
    }

    .season__scrim {
      position: absolute;
      inset: 0;
      background: linear-gradient(
        180deg,
        rgba(0, 0, 0, 0.22) 0%,
        transparent 35%,
        transparent 60%,
        rgba(0, 0, 0, 0.14) 100%
      );
      pointer-events: none;
    }

    .season__badges {
      position: absolute;
      top: 10px;
      left: 10px;
      right: 10px;
      z-index: 2;
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      pointer-events: none;
    }

    .season__tag {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 9px;
      border-radius: 20px;
      background: rgba(255, 255, 255, 0.92);
      border: 1px solid rgba(188, 240, 218, 0.85);
      color: #03543f;
      font-size: 0.68rem;
      font-weight: 700;
      letter-spacing: 0.02em;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
    }

    .season__tag--now {
      background: var(--lime);
      border-color: var(--lime);
      color: var(--green-900);
    }

    .season__dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--green-900);
    }

    .season__card {
      position: relative;
      z-index: 2;
      min-width: 0;
      padding: 10px 12px 12px;
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.97);
      border: 1px solid rgba(255, 255, 255, 0.85);
      box-shadow:
        0 6px 20px -3px rgba(0, 0, 0, 0.14),
        0 2px 6px -1px rgba(0, 0, 0, 0.06);
      backdrop-filter: blur(14px);
      -webkit-backdrop-filter: blur(14px);
      transition:
        transform 0.35s cubic-bezier(0.16, 1, 0.3, 1),
        box-shadow 0.35s ease;
    }

    .season:hover .season__card {
      transform: translateY(-2px);
      box-shadow:
        0 10px 26px -3px rgba(0, 0, 0, 0.18),
        0 4px 8px -1px rgba(0, 0, 0, 0.08);
    }

    .season__meta {
      display: flex;
      align-items: center;
      gap: 4px;
      margin-bottom: 2px;
      font-size: 0.62rem;
      font-weight: 700;
      letter-spacing: 0.03em;
      text-transform: uppercase;
      color: var(--muted);
    }

    .season.is-now .season__meta {
      color: var(--green-700, #1e5631);
    }

    .season__title {
      margin: 0 0 4px;
      font-size: 0.98rem;
      font-weight: 700;
      line-height: 1.25;
      color: var(--ink);
    }

    .season__note {
      margin: 0 0 8px;
      font-size: 0.8rem;
      line-height: 1.42;
      color: #4b5563;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }

    .season__foods-marquee {
      overflow: hidden;
      min-width: 0;
      padding-top: 7px;
      border-top: 1px solid rgba(0, 0, 0, 0.07);
      -webkit-mask-image: linear-gradient(
        90deg,
        transparent,
        #000 10px,
        #000 calc(100% - 10px),
        transparent
      );
      mask-image: linear-gradient(
        90deg,
        transparent,
        #000 10px,
        #000 calc(100% - 10px),
        transparent
      );
    }

    .season__foods-track {
      display: flex;
      width: max-content;
      animation: season-foods-scroll 18s linear infinite;
    }

    .season:hover .season__foods-track,
    .season:focus-within .season__foods-track {
      animation-play-state: paused;
    }

    @keyframes season-foods-scroll {
      to {
        transform: translateX(-50%);
      }
    }

    .season__foods {
      display: flex;
      flex-wrap: nowrap;
      flex: none;
      gap: 4px;
      margin: 0;
      padding: 0 4px 0 0;
      list-style: none;
    }

    .season__foods li {
      flex: none;
      white-space: nowrap;
      padding: 2px 6px;
      border-radius: 6px;
      background: #f1f5f0;
      color: #374151;
      font-size: 0.66rem;
      font-weight: 600;
    }

    .season.is-now .season__foods li {
      background: #ecfccb;
      color: #365314;
    }

    @media (prefers-reduced-motion: reduce) {
      .season__foods-marquee {
        overflow-x: auto;
        scrollbar-width: none;
        -webkit-mask-image: none;
        mask-image: none;
      }

      .season__foods-marquee::-webkit-scrollbar {
        display: none;
      }

      .season__foods-track {
        animation: none;
      }

      .season__foods[aria-hidden='true'] {
        display: none;
      }
    }

    /* CTA */
    .cta {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 48px;
      align-items: center;
    }

    .cta img {
      width: 100%;
      aspect-ratio: 4 / 3;
      object-fit: cover;
      object-position: center 20%;
      border-radius: var(--radius-lg);
    }

    .cta p {
      margin: 12px 0 24px;
      color: #3c453e;
    }

    .cta__buttons {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
    }

    @media (max-width: 1024px) {
      .concerns {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }

      .seasons {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }

    @media (max-width: 820px) {
      .verify,
      .without__inner,
      .cta {
        grid-template-columns: 1fr;
        gap: 32px;
      }

      .spot__head {
        display: none;
      }

      .spot__row {
        grid-template-columns: 1fr;
        gap: 10px;
      }

      .spot__label {
        display: flex;
      }
    }

    @media (max-width: 560px) {
      .rf-hero__media {
        display: grid;
        gap: 12px;
        height: auto;
      }

      .rf-hero__photo {
        aspect-ratio: 4 / 3;
        height: auto;
      }

      .rf-hero__badge {
        position: static;
      }

      .concerns,
      .seasons,
      .without ul {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class RealFood {
  protected readonly img = IMAGES;
  /** The warning signs listed in the hero. */
  protected readonly signs: { icon: IconName; text: string }[] = [
    { icon: 'clock', text: 'Mangoes bright yellow outside, hard inside' },
    { icon: 'info', text: 'Beans with a sharp insecticide smell' },
    { icon: 'eye', text: 'Palm oil redder than it should be' },
  ];
  protected readonly concerns = FOOD_CONCERNS;
  protected readonly tips = SPOT_TIPS;
  protected readonly verify = VERIFY_STEPS;
  protected readonly without = GROWN_WITHOUT;
  protected readonly seasons = SEASONS;
  protected readonly now = seasonFor();

  protected monthsLabel(months: number[]): string {
    return `${MONTHS[months[0] - 1]} – ${MONTHS[months[months.length - 1] - 1]}`;
  }
}
