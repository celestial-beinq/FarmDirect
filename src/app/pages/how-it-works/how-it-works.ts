import { Component, computed, effect, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IMAGES } from '../../core/data';
import { Icon, IconName } from '../../shared/icon';
import { PhotoPipe } from '../../shared/pipes';

const FAQ_TOPICS = ['All', 'Ordering', 'Delivery', 'Food & safety', 'Livestock', 'Payments', 'Farmers'] as const;
type FaqTopic = (typeof FAQ_TOPICS)[number];

interface Step {
  icon: IconName;
  title: string;
  text: string;
}

@Component({
  selector: 'app-how-it-works',
  imports: [RouterLink, Icon, PhotoPipe],
  template: `
    <section class="page-hero">
      <h1>How It Works</h1>
      <nav aria-label="Breadcrumb"><a routerLink="/">Home</a> / How It Works</nav>
    </section>

    <!-- Intro -->
    <section class="section">
      <div class="container intro">
        <div>
          <span class="eyebrow">Farm to door, every week</span>
          <h2>No middlemen. No warehouses. Just a weekly harvest made for you.</h2>
          <p>
            FarmDirect runs on a simple weekly rhythm. You order during the week, verified farmers
            harvest exactly what was ordered, and it arrives at your door on Sunday, usually less
            than three days after it left the soil.
          </p>
        </div>
        <ol class="cycle" aria-label="The weekly cycle">
          @for (day of cycle; track day.day) {
            <li>
              <span class="cycle__day">{{ day.day }}</span>
              <div>
                <strong>{{ day.title }}</strong>
                <small>{{ day.text }}</small>
              </div>
            </li>
          }
        </ol>
      </div>
    </section>

    <!-- Buyer / farmer tracks -->
    <section class="section section--tint">
      <div class="container">
        <div class="section-head">
          <span class="eyebrow">Step by step</span>
          <h2>Pick your side of the market</h2>
        </div>

        <div class="switcher" role="tablist" aria-label="Audience">
          <button
            type="button"
            role="tab"
            [attr.aria-selected]="track() === 'buyer'"
            [class.is-active]="track() === 'buyer'"
            (click)="track.set('buyer')"
          >
            <app-icon name="basket" [size]="18" /> For buyers
          </button>
          <button
            type="button"
            role="tab"
            [attr.aria-selected]="track() === 'farmer'"
            [class.is-active]="track() === 'farmer'"
            (click)="track.set('farmer')"
          >
            <app-icon name="leaf" [size]="18" /> For farmers
          </button>
        </div>

        <ol class="steps">
          @for (step of track() === 'buyer' ? buyerSteps : farmerSteps; track step.title) {
            <li>
              <span class="steps__num">{{ $index + 1 }}</span>
              <span class="steps__icon"><app-icon [name]="step.icon" [size]="22" /></span>
              <h3>{{ step.title }}</h3>
              <p>{{ step.text }}</p>
            </li>
          }
        </ol>

        <div class="center">
          @if (track() === 'buyer') {
            <a routerLink="/crops" class="btn btn--primary btn--pill">
              Start shopping <app-icon name="arrow-right" [size]="18" />
            </a>
          } @else {
            <a routerLink="/signup" class="btn btn--primary btn--pill">
              Join as a farmer <app-icon name="arrow-right" [size]="18" />
            </a>
          }
        </div>
      </div>
    </section>

    <!-- Livestock pools -->
    <section class="section">
      <div class="container pools">
        <img [src]="img.whitefulani | photo: 1000" alt="White Fulani cattle grazing in Nigeria" loading="lazy" />
        <div>
          <span class="eyebrow">Shared livestock</span>
          <h2>Too much cow for one family? Share it.</h2>
          <p>
            Livestock pools let several households buy one healthy animal together. Each family
            pays only for its share, and the meat is portioned and packed per share.
          </p>
          <ul>
            <li>
              <app-icon name="users" [size]="20" />
              <span><strong>Join or start a pool</strong> on any cow, goat or ram listing.</span>
            </li>
            <li>
              <app-icon name="chart" [size]="20" />
              <span><strong>Watch it fill</strong>: the progress bar shows how much is raised.</span>
            </li>
            <li>
              <app-icon name="box" [size]="20" />
              <span><strong>Get your portion</strong> delivered once the pool is fully funded.</span>
            </li>
          </ul>
          <a routerLink="/livestock" class="btn btn--primary btn--pill">
            Browse livestock <app-icon name="arrow-right" [size]="18" />
          </a>
        </div>
      </div>
    </section>

    <!-- FAQ -->
    <section class="section section--tint">
      <div class="container faq">
        <div class="section-head">
          <span class="eyebrow">Questions</span>
          <h2>Frequently asked questions</h2>
        </div>
        <div class="faq__tools">
          <label class="faq__search">
            <app-icon name="search" [size]="18" />
            <span class="faq__sr">Search questions</span>
            <input
              type="search"
              placeholder="Search questions, e.g. delivery, carbide, refund"
              [value]="faqQuery()"
              (input)="faqQuery.set($any($event.target).value)"
            />
            @if (faqQuery()) {
              <button type="button" class="faq__clear" aria-label="Clear search" (click)="faqQuery.set('')">
                <app-icon name="close" [size]="16" />
              </button>
            }
          </label>

          <div class="faq__topics" role="group" aria-label="Filter questions by topic">
            @for (t of faqTopics; track t) {
              <button
                type="button"
                class="faq__topic"
                [class.is-active]="faqTopic() === t"
                [attr.aria-pressed]="faqTopic() === t"
                (click)="faqTopic.set(t)"
              >
                {{ t }}
                <span class="faq__count">{{ topicCount(t) }}</span>
              </button>
            }
          </div>
        </div>

        <div class="faq__list">
          @for (item of visibleFaqs(); track item.q; let i = $index) {
            <div class="faq__item" [class.is-open]="openFaq() === item.q">
              <h3 class="faq__heading">
                <button
                  type="button"
                  class="faq__q"
                  [id]="'faq-q-' + i"
                  [attr.aria-expanded]="openFaq() === item.q"
                  [attr.aria-controls]="'faq-a-' + i"
                  (click)="toggleFaq(item.q)"
                >
                  <span class="faq__text">{{ item.q }}</span>
                  <span class="faq__icon" aria-hidden="true"><app-icon name="plus" [size]="16" /></span>
                </button>
              </h3>
              <div
                class="faq__a"
                role="region"
                [id]="'faq-a-' + i"
                [attr.aria-labelledby]="'faq-q-' + i"
                [attr.aria-hidden]="openFaq() !== item.q"
              >
                <div class="faq__a-inner">
                  <p>{{ item.a }}</p>
                  <span class="faq__tag">{{ item.topic }}</span>
                </div>
              </div>
            </div>
          } @empty {
            <div class="faq__empty">
              <strong>No questions match “{{ faqQuery() }}”.</strong>
              <p>
                Try another word,
                <button type="button" class="faq__link" (click)="resetFaq()">show all questions</button>,
                or <a routerLink="/contact">ask us directly</a>.
              </p>
            </div>
          }
        </div>
        <p class="faq__more">
          Still have a question? <a routerLink="/contact">Get in touch with us</a>
        </p>
      </div>
    </section>
  `,
  styles: `
    h2 {
      font-size: clamp(1.6rem, 3.2vw, 2.3rem);
    }

    .center {
      display: flex;
      justify-content: center;
      margin-top: 36px;
    }

    /* Intro + cycle */
    .intro {
      display: grid;
      grid-template-columns: 1.1fr 1fr;
      gap: 56px;
      align-items: center;
    }

    .intro h2 {
      margin: 16px 0 18px;
    }

    .intro p {
      color: #3c453e;
    }

    .cycle {
      position: relative;
      display: grid;
      gap: 14px;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .cycle::before {
      content: '';
      position: absolute;
      top: 28px;
      bottom: 28px;
      left: 27px;
      width: 2px;
      background: var(--line);
    }

    .cycle li {
      position: relative;
      display: flex;
      align-items: center;
      gap: 18px;
      padding: 14px 18px 14px 0;
    }

    .cycle__day {
      display: grid;
      place-items: center;
      flex: none;
      width: 56px;
      height: 56px;
      border-radius: 50%;
      background: var(--green-900);
      color: var(--lime);
      font-family: var(--font-display);
      font-weight: 800;
      font-size: 0.85rem;
      box-shadow: 0 0 0 6px var(--white);
    }

    .cycle strong {
      display: block;
      font-size: 1rem;
    }

    .cycle small {
      display: block;
      color: var(--muted);
      font-size: 0.88rem;
    }

    /* Switcher */
    .switcher {
      display: flex;
      justify-content: center;
      gap: 6px;
      width: fit-content;
      margin: -12px auto 36px;
      padding: 5px;
      border-radius: 999px;
      background: var(--white);
      box-shadow: var(--shadow);
    }

    .switcher button {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 10px 20px;
      border-radius: 999px;
      font-weight: 600;
      font-size: 0.9rem;
      color: var(--muted);
      transition:
        background 0.2s,
        color 0.2s;
    }

    .switcher button.is-active {
      background: var(--green-900);
      color: var(--white);
    }

    /* Steps */
    .steps {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 20px;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .steps li {
      position: relative;
      padding: 28px 22px 24px;
      border-radius: var(--radius);
      background: var(--white);
      box-shadow: var(--shadow);
    }

    .steps__num {
      position: absolute;
      top: 18px;
      right: 20px;
      font-family: var(--font-display);
      font-size: 2.2rem;
      font-weight: 800;
      line-height: 1;
      color: var(--sand);
    }

    .steps__icon {
      display: grid;
      place-items: center;
      width: 48px;
      height: 48px;
      margin-bottom: 18px;
      border-radius: 14px;
      background: var(--lime-soft);
      color: var(--green-900);
    }

    .steps h3 {
      font-size: 1.05rem;
      margin-bottom: 8px;
    }

    .steps p {
      font-size: 0.9rem;
      color: var(--muted);
    }

    /* Pools */
    .pools {
      display: grid;
      grid-template-columns: 1fr 1.1fr;
      gap: 56px;
      align-items: center;
    }

    .pools img {
      width: 100%;
      aspect-ratio: 4 / 3.4;
      object-fit: cover;
      border-radius: var(--radius-lg);
    }

    .pools h2 {
      margin: 16px 0 16px;
    }

    .pools p {
      color: #3c453e;
    }

    .pools ul {
      display: grid;
      gap: 14px;
      margin: 24px 0 30px;
    }

    .pools li {
      display: flex;
      gap: 12px;
      align-items: flex-start;
      font-size: 0.95rem;
    }

    .pools li app-icon {
      margin-top: 2px;
      color: #059669;
    }

    /* FAQ */
    .faq {
      max-width: 820px;
    }

    .faq__tools {
      display: grid;
      gap: 12px;
      margin-bottom: 18px;
    }

    .faq__search {
      position: relative;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 0 14px;
      border: 1px solid var(--line);
      border-radius: 999px;
      background: var(--white);
      color: var(--muted);
      transition: border-color 0.2s ease, box-shadow 0.2s ease;
    }

    .faq__search:focus-within {
      border-color: var(--green-900);
      box-shadow: 0 0 0 3px rgba(30, 86, 49, 0.12);
    }

    .faq__search input {
      flex: 1;
      min-width: 0;
      padding: 13px 0;
      border: 0;
      outline: none;
      background: transparent;
      font: inherit;
      font-size: 0.95rem;
      color: var(--ink);
    }

    .faq__search input::-webkit-search-cancel-button {
      display: none;
    }

    .faq__clear {
      display: inline-flex;
      padding: 6px;
      border-radius: 50%;
      color: var(--muted);
    }

    .faq__clear:hover,
    .faq__clear:focus-visible {
      background: #f1f5f0;
      color: var(--ink);
    }

    .faq__sr {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }

    .faq__topics {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }

    .faq__topic {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 7px 12px;
      border: 1px solid var(--line);
      border-radius: 999px;
      background: var(--white);
      color: var(--ink);
      font-size: 0.82rem;
      font-weight: 600;
      transition: background 0.2s ease, color 0.2s ease, border-color 0.2s ease;
    }

    .faq__topic:hover {
      border-color: #c7d2c4;
    }

    .faq__topic.is-active {
      background: var(--green-900);
      border-color: var(--green-900);
      color: var(--white);
    }

    .faq__count {
      min-width: 20px;
      padding: 1px 6px;
      border-radius: 999px;
      background: #f1f5f0;
      color: var(--muted);
      font-size: 0.7rem;
      text-align: center;
    }

    .faq__topic.is-active .faq__count {
      background: rgba(255, 255, 255, 0.18);
      color: var(--white);
    }

    .faq__list {
      display: grid;
      gap: 10px;
    }

    .faq__item {
      border-radius: var(--radius);
      background: var(--white);
      border: 1px solid var(--line);
      transition: box-shadow 0.25s ease, border-color 0.25s ease;
    }

    .faq__item:hover {
      border-color: #c7d2c4;
    }

    .faq__item.is-open {
      border-color: transparent;
      box-shadow: var(--shadow);
    }

    .faq__heading {
      margin: 0;
      font-size: inherit;
    }

    .faq__q {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      width: 100%;
      padding: 18px 22px;
      background: none;
      border: 0;
      border-radius: var(--radius);
      font: inherit;
      font-weight: 600;
      color: var(--ink);
      text-align: left;
      cursor: pointer;
    }

    .faq__q:focus-visible {
      outline: 2px solid var(--green-900);
      outline-offset: -2px;
    }

    .faq__icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: none;
      width: 30px;
      height: 30px;
      border-radius: 50%;
      background: #f1f5f0;
      color: var(--muted);
      transition: transform 0.3s cubic-bezier(0.16, 1, 0.3, 1), background 0.2s ease, color 0.2s ease;
    }

    .faq__q:hover .faq__icon {
      background: #e6ede3;
      color: var(--ink);
    }

    .faq__item.is-open .faq__icon {
      transform: rotate(45deg);
      background: var(--green-900);
      color: var(--white);
    }

    /* Smooth open/close without measuring heights */
    .faq__a {
      display: grid;
      grid-template-rows: 0fr;
      transition: grid-template-rows 0.35s cubic-bezier(0.16, 1, 0.3, 1);
    }

    .faq__item.is-open .faq__a {
      grid-template-rows: 1fr;
    }

    .faq__a-inner {
      min-height: 0;
      overflow: hidden;
      opacity: 0;
      transform: translateY(-4px);
      transition: opacity 0.25s ease, transform 0.35s cubic-bezier(0.16, 1, 0.3, 1);
    }

    .faq__item.is-open .faq__a-inner {
      opacity: 1;
      transform: none;
    }

    .faq__a p {
      margin: 0;
      padding: 0 22px 12px;
      color: var(--muted);
      font-size: 0.93rem;
      line-height: 1.6;
    }

    .faq__tag {
      display: inline-block;
      margin: 0 22px 18px;
      padding: 2px 9px;
      border-radius: 999px;
      background: #f1f5f0;
      color: var(--muted);
      font-size: 0.72rem;
      font-weight: 600;
    }

    .faq__empty {
      padding: 28px 22px;
      border: 1px dashed var(--line);
      border-radius: var(--radius);
      background: var(--white);
      text-align: center;
    }

    .faq__empty p {
      margin: 6px 0 0;
      color: var(--muted);
      font-size: 0.9rem;
    }

    .faq__empty a,
    .faq__link {
      font-weight: 700;
      color: var(--green-900);
      text-decoration: underline;
    }

    @media (prefers-reduced-motion: reduce) {
      .faq__a,
      .faq__a-inner,
      .faq__icon {
        transition: none;
      }
    }

    .faq__more {
      margin-top: 28px;
      text-align: center;
      color: var(--muted);
    }

    .faq__more a {
      font-weight: 700;
      color: var(--green-900);
      text-decoration: underline;
    }

    @media (max-width: 960px) {
      .steps {
        grid-template-columns: repeat(2, 1fr);
      }
    }

    @media (max-width: 820px) {
      .intro,
      .pools {
        grid-template-columns: 1fr;
        gap: 36px;
      }
    }

    @media (max-width: 520px) {
      .steps {
        grid-template-columns: 1fr;
      }

      .switcher button {
        padding: 9px 14px;
        font-size: 0.84rem;
      }
    }
  `,
})
export class HowItWorks {
  protected readonly img = IMAGES;
  protected readonly track = signal<'buyer' | 'farmer'>('buyer');

  protected readonly cycle = [
    { day: 'MON', title: 'Orders open', text: 'Browse the week’s harvest and fill your basket.' },
    { day: 'THU', title: 'Midnight cut-off', text: 'Orders close so farmers know what to pick.' },
    { day: 'FRI', title: 'Harvest & pack', text: 'Farmers harvest only what was ordered.' },
    { day: 'SUN', title: 'Delivered fresh', text: 'Your order arrives at your door.' },
  ];

  protected readonly buyerSteps: Step[] = [
    {
      icon: 'search',
      title: 'Browse the harvest',
      text: 'Explore crops and livestock from verified farms. Every item shows the farm region it comes from.',
    },
    {
      icon: 'basket',
      title: 'Order by Thursday',
      text: 'Add items to your basket and check out securely before the Thursday midnight cut-off.',
    },
    {
      icon: 'leaf',
      title: 'We harvest for you',
      text: 'Over the weekend, farmers harvest and pack exactly what you ordered, nothing sits in storage.',
    },
    {
      icon: 'truck',
      title: 'Sunday delivery',
      text: 'Your produce arrives at your door on Sunday. Track every step from your account.',
    },
  ];

  protected readonly farmerSteps: Step[] = [
    {
      icon: 'user',
      title: 'Create a farmer account',
      text: 'Sign up as a farmer with your farm name and location. It is free to join.',
    },
    {
      icon: 'shield',
      title: 'Get verified',
      text: 'Complete a quick KYC check. We only list farms we have verified, which builds trust with buyers.',
    },
    {
      icon: 'tag',
      title: 'List your produce',
      text: 'Add crops or livestock with prices and available quantities from your dashboard.',
    },
    {
      icon: 'chart',
      title: 'Harvest and get paid',
      text: 'Receive orders each Thursday, harvest to order, and get paid fairly for every sale.',
    },
  ];

  /* ---- FAQ: search, topic filter, one answer open at a time ---- */
  protected readonly faqTopics = FAQ_TOPICS;
  protected readonly faqQuery = signal('');
  protected readonly faqTopic = signal<FaqTopic>('All');
  /** The question whose answer is open (the first one starts open). */
  protected readonly openFaq = signal<string | null>(null);

  protected readonly faqs: ReadonlyArray<{ q: string; a: string; topic: Exclude<FaqTopic, 'All'> }> = [
    {
      topic: 'Ordering',
      q: 'When is the order cut-off?',
      a: 'Orders close every Thursday at midnight. Anything ordered after that joins the following week’s batch for the next Sunday delivery.',
    },
    {
      topic: 'Delivery',
      q: 'Where do you deliver?',
      a: 'We deliver across Nigeria. Each farm delivers its own order and sets a delivery fee based on how far you are: the same state, the same region, or another region. You see every fee in your basket before you pay.',
    },
    {
      topic: 'Food & safety',
      q: 'How do I know the produce is genuine?',
      a: 'Every farmer goes through verification before listing, and every item shows its farm region. Produce is harvested only after you order, so it is never forced-ripened or stored for weeks.',
    },
    {
      topic: 'Food & safety',
      q: 'Do your farmers use carbide, Sniper or dyes?',
      a: 'No. Every farm agrees not to ripen fruit with calcium carbide, not to treat stored food with dichlorvos (Sniper) or other insecticides, and not to colour food with dyes. Farms that break these rules are suspended. Our Real Food Guide explains how to spot these at the market too.',
    },
    {
      topic: 'Food & safety',
      q: 'Is your food genetically modified?',
      a: 'Farms declare the seed they plant, and we list local and heritage varieties. If you want to know a particular item’s seed source, ask us and we will check with the farm.',
    },
    {
      topic: 'Livestock',
      q: 'Is the livestock given drugs or steroids?',
      a: 'Our animals are raised on pasture by verified pastoralists and checked by a vet before sale. We do not accept animals fattened with steroids.',
    },
    {
      topic: 'Ordering',
      q: 'What if something arrives that is not right?',
      a: 'Tell us within 24 hours of delivery with a photo, from your account or the contact page. We will replace it or refund you, and we follow it up with the farm.',
    },
    {
      topic: 'Livestock',
      q: 'How do livestock pools work?',
      a: 'Several families each pay for a share of one animal. When the pool is fully funded, the animal is processed, portioned per share and delivered. If a pool does not fill, contributions are returned.',
    },
    {
      topic: 'Payments',
      q: 'How do I pay?',
      a: 'You pay securely online with Paystack (card, bank transfer or USSD). You are charged exactly the total shown in your basket: your items plus each farm’s delivery fee. You get a confirmation email as soon as your payment goes through.',
    },
    {
      topic: 'Farmers',
      q: 'I am a farmer. How much does it cost to sell?',
      a: 'Creating a farmer account and listing produce is free. You set your own prices, discounts and delivery fees from your dashboard. Contact our team for details on fees per completed order.',
    },
  ];

  /** Questions matching the chosen topic and the search words (in the question or answer). */
  protected readonly visibleFaqs = computed(() => {
    const topic = this.faqTopic();
    const words = this.faqQuery().toLowerCase().split(/\s+/).filter(Boolean);
    return this.faqs.filter(
      (f) =>
        (topic === 'All' || f.topic === topic) &&
        words.every((w) => `${f.q} ${f.a} ${f.topic}`.toLowerCase().includes(w)),
    );
  });

  protected topicCount(topic: FaqTopic): number {
    return topic === 'All' ? this.faqs.length : this.faqs.filter((f) => f.topic === topic).length;
  }

  protected toggleFaq(q: string): void {
    this.openFaq.update((open) => (open === q ? null : q));
  }

  protected resetFaq(): void {
    this.faqQuery.set('');
    this.faqTopic.set('All');
  }

  constructor() {
    this.openFaq.set(this.faqs[0].q);
    // When the list is filtered down, open the first match so an answer is always in view.
    effect(() => {
      const visible = this.visibleFaqs();
      const open = untracked(() => this.openFaq());
      if (visible.length && !visible.some((f) => f.q === open) && (this.faqQuery() || this.faqTopic() !== 'All')) {
        this.openFaq.set(visible[0].q);
      }
    });
  }
}
