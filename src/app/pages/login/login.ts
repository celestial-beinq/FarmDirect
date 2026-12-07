import { Component, OnDestroy, OnInit, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth.service';
import { IMAGES } from '../../core/data';
import { sanitizeEmail, sanitizeText } from '../../core/sanitizer';
import { Supabase } from '../../core/supabase';
import { Icon } from '../../shared/icon';
import { PhotoPipe } from '../../shared/pipes';

@Component({
  selector: 'app-login',
  imports: [RouterLink, Icon, PhotoPipe],
  template: `
    <section class="auth">
      <!-- Brand panel -->
      <aside class="auth__visual">
        <div class="auth__photo">
          <img
            [src]="img.farmfield | photo: 1200"
            alt="Young maize growing in rows beside a banana plantation"
          />
        </div>
        <div class="auth__visual-inner">
          <span class="auth__kicker">
            <app-icon name="leaf" [size]="16" />
            Farm-to-door marketplace
          </span>
          <h2>
            @if (mode() === 'in') {
              Good to see you again.
            } @else if (mode() === 'confirm') {
              Verify your email.
            } @else if (mode() === 'forgot') {
              Let's get you back in.
            } @else {
              Fresh food starts with a direct connection.
            }
          </h2>
          <p class="auth__lede">
            Order straight from verified Nigerian farms. Harvested for your order, delivered to your
            door, nothing in between.
          </p>

          <ul class="auth__perks">
            <li>
              <span><app-icon name="shield" [size]="18" /></span>
              <div>
                <strong>Verified farms only</strong>
                <small>Every farmer is checked before listing.</small>
              </div>
            </li>
            <li>
              <span><app-icon name="truck" [size]="18" /></span>
              <div>
                <strong>Harvested to order</strong>
                <small>From the farm gate to your gate in days.</small>
              </div>
            </li>
            <li>
              <span><app-icon name="users" [size]="18" /></span>
              <div>
                <strong>Shared livestock pools</strong>
                <small>Split a cow or ram with other families.</small>
              </div>
            </li>
          </ul>

          <figure class="auth__quote">
            <blockquote>
              “The tomatoes actually taste like tomatoes, and I know exactly which farm they came
              from.”
            </blockquote>
            <figcaption>FarmDirect customer, Lagos</figcaption>
          </figure>
        </div>
      </aside>

      <!-- Form side -->
      <div class="auth__main">
        <div class="auth__card">
          @if (verified(); as done) {
            <div class="success" role="status" aria-live="polite">
              <svg class="success__mark" viewBox="0 0 52 52" aria-hidden="true">
                <circle class="success__circle" cx="26" cy="26" r="24" fill="none" />
                <path class="success__tick" fill="none" d="M15 27l7 7 15-16" />
              </svg>
              <h2>{{ done.title ?? 'You’re all set' }}{{ done.name ? ', ' + done.name : '' }}!</h2>
              <p>{{ done.message ?? 'Your email is confirmed and your account is ready.' }}</p>
              @if (done.destination) {
                <p class="success__next">
                  <span class="spinner spinner--dark" aria-hidden="true"></span>
                  Taking you to {{ done.destination }}…
                </p>
              }
            </div>
          }
          <a routerLink="/" class="auth__back">
            <app-icon name="arrow-left" [size]="16" /> Back to home
          </a>

          <header class="auth__head">
            <h1>
              @if (mode() === 'confirm') {
                Confirm your email
              } @else if (mode() === 'forgot') {
                @if (resetStep() === 'email') {
                  Forgot your password?
                } @else if (resetStep() === 'code') {
                  Check your email
                } @else {
                  Set a new password
                }
              } @else if (mode() === 'up') {
                Create your account
              } @else {
                Welcome back
              }
            </h1>
            <p>
              @if (mode() === 'confirm') {
                Enter the confirmation code sent to your email to verify your account.
              } @else if (mode() === 'forgot') {
                @if (resetStep() === 'email') {
                  Enter your email and we’ll send you a code to reset it.
                } @else if (resetStep() === 'code') {
                  Enter the {{ codeLength }}-digit code we sent you.
                } @else {
                  Choose a strong password you haven’t used before.
                }
              } @else if (mode() === 'up') {
                Join FarmDirect in under a minute: it’s free.
              } @else {
                Sign in to track orders, manage your basket and more.
              }
            </p>
          </header>

          @if (mode() === 'in' || mode() === 'up') {
            <div class="tabs" role="tablist" aria-label="Account">
              <button
                type="button"
                role="tab"
                [attr.aria-selected]="mode() === 'in'"
                [class.is-active]="mode() === 'in'"
                (click)="setMode('in')"
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                [attr.aria-selected]="mode() === 'up'"
                [class.is-active]="mode() === 'up'"
                (click)="setMode('up')"
              >
                Create account
              </button>
              <span class="tabs__glider" [class.is-right]="mode() === 'up'" aria-hidden="true"></span>
            </div>
          }

          @if (!supabase.configured) {
            <p class="alert alert--info">
              <app-icon name="info" [size]="18" />
              <span>
                Accounts are not set up yet. Add your Supabase details to the .env file (see
                SETUP.md) and restart the site.
              </span>
            </p>
          }

          @if (errorParam() === 'suspended') {
            <p class="alert alert--bad" role="alert">
              <app-icon name="info" [size]="18" />
              <span>
                Your account is currently suspended. Please
                <a routerLink="/contact">contact support</a>.
              </span>
            </p>
          }

          @if (reason() === 'inactivity') {
            <p class="alert alert--info" role="alert">
              <app-icon name="lock" [size]="18" />
              <span>
                For your security, you were signed out after 5 minutes of inactivity. Please sign
                in again.
              </span>
            </p>
          }

          @if (confirmEmail() && (mode() === 'in' || mode() === 'up')) {
            <p class="alert alert--good" role="status">
              <app-icon name="mail" [size]="18" />
              <span>
                Almost done: we’ve sent a confirmation code to your email.
                <button type="button" class="confirm-link-btn" (click)="setMode('confirm')">Enter code</button>
              </span>
            </p>
          }

          @if (mode() === 'confirm') {
            <form class="auth-form" novalidate (submit)="$event.preventDefault(); verifyCode()">
              <div class="confirm-email-chip">
                <app-icon name="mail" [size]="18" />
                <span class="confirm-email-chip__text">{{ email() }}</span>
                <button type="button" class="confirm-email-chip__edit" (click)="setMode('up')">
                  Change
                </button>
              </div>

              <div class="field">
                <label for="auth-code">Enter the {{ codeLength }}-digit code</label>
                <!-- One real input laid over the boxes, so paste, autofill from
                     the email ("one-time-code") and screen readers all work. -->
                <div class="otp" [class.is-focused]="codeFocused()" [class.has-error]="!!error()">
                  <input
                    #code
                    id="auth-code"
                    class="otp__input"
                    type="text"
                    inputmode="numeric"
                    pattern="[0-9]*"
                    autocomplete="one-time-code"
                    [attr.maxlength]="codeLength"
                    required
                    [value]="confirmationCode()"
                    (input)="onCodeInput(code)"
                    (focus)="codeFocused.set(true)"
                    (blur)="codeFocused.set(false)"
                  />
                  @for (i of codeSlots; track i) {
                    <span
                      class="otp__box"
                      aria-hidden="true"
                      [class.is-filled]="i < confirmationCode().length"
                      [class.is-active]="codeFocused() && i === activeSlot()"
                    >
                      {{ confirmationCode().charAt(i) }}
                    </span>
                  }
                </div>
                <p class="field-hint">
                  Please check your inbox or spam folder for your confirmation code.
                  @if (debugMode && demoCodeHint()) {
                    <span class="demo-code-note">Demo code: {{ demoCodeHint() }}</span>
                  }
                </p>
              </div>

              @if (error()) {
                <p class="alert alert--bad" role="alert">
                  <app-icon name="info" [size]="18" />
                  <span>{{ error() }}</span>
                </p>
              }

              @if (resendMessage()) {
                <p class="alert alert--good" role="status">
                  <app-icon name="check" [size]="18" />
                  <span>{{ resendMessage() }}</span>
                </p>
              }

              <button
                type="submit"
                class="auth-submit"
                [disabled]="busy() || !confirmationCode().trim()"
              >
                @if (busy()) {
                  <span class="spinner" aria-hidden="true"></span> Verifying…
                } @else {
                  Verify and sign in
                  <app-icon name="arrow-right" [size]="18" />
                }
              </button>

              <div class="resend-row">
                <span>Didn’t receive the code?</span>
                <button
                  type="button"
                  class="resend-btn"
                  [disabled]="resendCooldown() > 0 || resendBusy()"
                  (click)="resendCode()"
                >
                  @if (resendCooldown() > 0) {
                    Resend in {{ resendCooldown() }}s
                  } @else if (resendBusy()) {
                    Sending…
                  } @else {
                    Resend code
                  }
                </button>
              </div>

              <p class="switch">
                Want to sign in with an existing account?
                <button type="button" (click)="setMode('in')">Sign in</button>
              </p>
            </form>
          } @else if (mode() === 'forgot') {
            <div class="steps steps--reset">
              <p class="steps__label">
                Step {{ resetStepNumber() }} of 3 <span aria-hidden="true">·</span>
                <strong>{{ resetTitles[resetStepNumber() - 1] }}</strong>
              </p>
              <div class="steps__bar" aria-hidden="true">
                @for (n of [1, 2, 3]; track n) {
                  <span [class.is-done]="n <= resetStepNumber()"></span>
                }
              </div>
            </div>

            @if (resetStep() === 'email') {
              <form class="auth-form" novalidate (submit)="$event.preventDefault(); sendResetCode()">
                <div class="field">
                  <label for="reset-email">Email address</label>
                  <div class="field__control">
                    <app-icon name="mail" [size]="18" />
                    <input maxlength="254"
                      #resetMail
                      id="reset-email"
                      type="email"
                      name="email"
                      autocomplete="email"
                      placeholder="you@example.com"
                      required
                      [value]="email()"
                      (input)="email.set(resetMail.value)"
                    />
                  </div>
                </div>

                @if (error()) {
                  <p class="alert alert--bad" role="alert">
                    <app-icon name="info" [size]="18" />
                    <span>{{ error() }}</span>
                  </p>
                }

                <button type="submit" class="auth-submit" [disabled]="busy()">
                  @if (busy()) {
                    <span class="spinner" aria-hidden="true"></span> Sending…
                  } @else {
                    Send reset code <app-icon name="arrow-right" [size]="18" />
                  }
                </button>

                <p class="switch">
                  Remembered it?
                  <button type="button" (click)="setMode('in')">Back to sign in</button>
                </p>
              </form>
            } @else if (resetStep() === 'code') {
              <form class="auth-form" novalidate (submit)="$event.preventDefault(); checkResetCode()">
                <div class="confirm-email-chip">
                  <app-icon name="mail" [size]="18" />
                  <span class="confirm-email-chip__text">{{ email() }}</span>
                  <button type="button" class="confirm-email-chip__edit" (click)="resetStep.set('email')">
                    Change
                  </button>
                </div>

                <div class="field">
                  <label for="auth-code">Enter the {{ codeLength }}-digit code</label>
                  <div class="otp" [class.is-focused]="codeFocused()" [class.has-error]="!!error()">
                    <input
                      #resetCode
                      id="auth-code"
                      class="otp__input"
                      type="text"
                      inputmode="numeric"
                      pattern="[0-9]*"
                      autocomplete="one-time-code"
                      [attr.maxlength]="codeLength"
                      required
                      [value]="confirmationCode()"
                      (input)="onCodeInput(resetCode)"
                      (focus)="codeFocused.set(true)"
                      (blur)="codeFocused.set(false)"
                    />
                    @for (i of codeSlots; track i) {
                      <span
                        class="otp__box"
                        aria-hidden="true"
                        [class.is-filled]="i < confirmationCode().length"
                        [class.is-active]="codeFocused() && i === activeSlot()"
                      >
                        {{ confirmationCode().charAt(i) }}
                      </span>
                    }
                  </div>
                  <p class="field-hint">
                    Check your inbox or spam folder.
                    @if (debugMode && demoCodeHint()) {
                      <span class="demo-code-note">Demo code: {{ demoCodeHint() }}</span>
                    }
                  </p>
                </div>

                @if (resendMessage()) {
                  <p class="alert alert--good" role="status">
                    <app-icon name="check" [size]="18" />
                    <span>{{ resendMessage() }}</span>
                  </p>
                }

                @if (error()) {
                  <p class="alert alert--bad" role="alert">
                    <app-icon name="info" [size]="18" />
                    <span>{{ error() }}</span>
                  </p>
                }

                <button type="submit" class="auth-submit" [disabled]="busy()">
                  @if (busy()) {
                    <span class="spinner" aria-hidden="true"></span> Checking…
                  } @else {
                    Verify code <app-icon name="arrow-right" [size]="18" />
                  }
                </button>

                <div class="resend-row">
                  <span>Didn’t get a code?</span>
                  <button
                    type="button"
                    class="resend-btn"
                    [disabled]="resendCooldown() > 0 || busy()"
                    (click)="sendResetCode(true)"
                  >
                    @if (resendCooldown() > 0) {
                      Resend in {{ resendCooldown() }}s
                    } @else {
                      Resend code
                    }
                  </button>
                </div>
              </form>
            } @else {
              <form class="auth-form" novalidate (submit)="$event.preventDefault(); saveNewPassword()">
                <div class="field">
                  <label for="reset-password">New password</label>
                  <div class="field__control">
                    <app-icon name="lock" [size]="18" />
                    <input maxlength="72"
                      #newPass
                      id="reset-password"
                      [type]="showPassword() ? 'text' : 'password'"
                      name="new-password"
                      placeholder="At least 8 characters"
                      autocomplete="new-password"
                      required
                      minlength="8"
                      [value]="password()"
                      (input)="password.set(newPass.value)"
                    />
                    <button
                      type="button"
                      class="field__toggle"
                      [attr.aria-label]="showPassword() ? 'Hide password' : 'Show password'"
                      [attr.aria-pressed]="showPassword()"
                      (click)="showPassword.set(!showPassword())"
                    >
                      <app-icon [name]="showPassword() ? 'eye-off' : 'eye'" [size]="18" />
                    </button>
                  </div>
                  <div class="strength" [attr.data-level]="strength()">
                    <span></span><span></span><span></span>
                    <small>{{ strengthLabel() }}</small>
                  </div>
                </div>

                @if (error()) {
                  <p class="alert alert--bad" role="alert">
                    <app-icon name="info" [size]="18" />
                    <span>{{ error() }}</span>
                  </p>
                }

                <button type="submit" class="auth-submit" [disabled]="busy()">
                  @if (busy()) {
                    <span class="spinner" aria-hidden="true"></span> Saving…
                  } @else {
                    Save new password <app-icon name="arrow-right" [size]="18" />
                  }
                </button>
              </form>
            }
          } @else {
            <form class="auth-form" novalidate (submit)="$event.preventDefault(); submit()">
              @if (mode() === 'up') {
                <div class="steps">
                  <p class="steps__label">
                    Step {{ upStep() }} of 3 <span aria-hidden="true">·</span>
                    <strong>{{ stepTitles[upStep() - 1] }}</strong>
                  </p>
                  <div class="steps__bar" aria-hidden="true">
                    @for (n of [1, 2, 3]; track n) {
                      <span [class.is-done]="n <= upStep()"></span>
                    }
                  </div>
                </div>
              }

              @if (mode() === 'up' && upStep() === 1) {
                <fieldset class="roles">
                  <legend>I’m joining as</legend>
                  <div class="roles__grid" role="radiogroup" aria-label="Account type">
                    <button
                      type="button"
                      role="radio"
                      [attr.aria-checked]="role() === 'customer'"
                      [class.is-chosen]="role() === 'customer'"
                      (click)="role.set('customer')"
                    >
                      <span class="roles__icon"><app-icon name="basket" [size]="18" /></span>
                      <span class="roles__text">
                        <strong>A buyer</strong>
                        <small>Order produce and join livestock pools</small>
                      </span>
                      <span class="roles__tick"><app-icon name="check" [size]="14" /></span>
                    </button>
                    <button
                      type="button"
                      role="radio"
                      [attr.aria-checked]="role() === 'farmer'"
                      [class.is-chosen]="role() === 'farmer'"
                      (click)="role.set('farmer')"
                    >
                      <span class="roles__icon"><app-icon name="leaf" [size]="18" /></span>
                      <span class="roles__text">
                        <strong>A farmer</strong>
                        <small>List produce and receive orders</small>
                      </span>
                      <span class="roles__tick"><app-icon name="check" [size]="14" /></span>
                    </button>
                  </div>
                </fieldset>
              }

              @if (mode() === 'up' && upStep() === 2) {
                <div class="field">
                  <label for="auth-name">Full name</label>
                  <div class="field__control">
                    <app-icon name="user" [size]="18" />
                    <input
                      #fullName
                      id="auth-name"
                      name="name"
                      autocomplete="name"
                      placeholder="e.g. Ngozi Adebayo"
                      [value]="name()"
                      required
                      maxlength="120"
                      (input)="name.set(fullName.value)"
                    />
                  </div>
                </div>

                @if (role() === 'farmer') {
                  <div class="field-stack">
                    <div class="field">
                      <label for="auth-farm">Farm name</label>
                      <div class="field__control">
                        <app-icon name="leaf" [size]="18" />
                        <input
                          #farm
                          id="auth-farm"
                          name="farm"
                          placeholder="Green Valley Farm"
                          [value]="farmName()"
                          required
                          maxlength="120"
                          (input)="farmName.set(farm.value)"
                        />
                      </div>
                    </div>
                    <div class="field">
                      <label for="auth-location">Farm location</label>
                      <div class="field__control">
                        <app-icon name="pin" [size]="18" />
                        <input
                          #place
                          id="auth-location"
                          name="location"
                          placeholder="Town, State"
                          [value]="farmLocation()"
                          maxlength="160"
                          (input)="farmLocation.set(place.value)"
                        />
                      </div>
                    </div>
                  </div>
                }
              }

              @if (mode() === 'in' || upStep() === 3) {
              <div class="field">
                <label for="auth-email">Email address</label>
                <div class="field__control">
                  <app-icon name="mail" [size]="18" />
                  <input maxlength="254"
                    #mail
                    id="auth-email"
                    type="email"
                    name="email"
                    autocomplete="email"
                    placeholder="you@example.com"
                    [value]="email()"
                    required
                    (input)="email.set(mail.value)"
                  />
                </div>
              </div>

              <div class="field">
                <div class="field__label-row">
                  <label for="auth-password">Password</label>
                  @if (mode() === 'in') {
                    <button type="button" class="forgot-link" (click)="startForgot()">
                      Forgot password?
                    </button>
                  }
                </div>
                <div class="field__control">
                  <app-icon name="lock" [size]="18" />
                  <input maxlength="72"
                    #pass
                    id="auth-password"
                    [type]="showPassword() ? 'text' : 'password'"
                    name="password"
                    [placeholder]="mode() === 'in' ? 'Your password' : 'At least 8 characters'"
                    required
                    minlength="8"
                    [attr.autocomplete]="mode() === 'in' ? 'current-password' : 'new-password'"
                    [value]="password()"
                    (input)="password.set(pass.value)"
                  />
                  <button
                    type="button"
                    class="field__toggle"
                    [attr.aria-label]="showPassword() ? 'Hide password' : 'Show password'"
                    [attr.aria-pressed]="showPassword()"
                    (click)="showPassword.set(!showPassword())"
                  >
                    <app-icon [name]="showPassword() ? 'eye-off' : 'eye'" [size]="18" />
                  </button>
                </div>
                @if (mode() === 'up') {
                  <div class="strength" [attr.data-level]="strength()">
                    <span></span><span></span><span></span>
                    <small>{{ strengthLabel() }}</small>
                  </div>
                }
              </div>
              }

              @if (error()) {
                <p class="alert alert--bad" role="alert">
                  <app-icon name="info" [size]="18" />
                  <span>{{ error() }}</span>
                </p>
              }

              <div class="auth-actions">
                @if (mode() === 'up' && upStep() > 1) {
                  <button type="button" class="auth-back-step" [disabled]="busy()" (click)="prevStep()">
                    <app-icon name="arrow-left" [size]="18" /> Back
                  </button>
                }
                <button type="submit" class="auth-submit" [disabled]="busy()">
                  @if (busy()) {
                    <span class="spinner" aria-hidden="true"></span> Please wait…
                  } @else {
                    {{ mode() === 'in' ? 'Sign in' : upStep() < 3 ? 'Continue' : 'Create account' }}
                    <app-icon name="arrow-right" [size]="18" />
                  }
                </button>
              </div>

              @if (mode() === 'up' && upStep() === 3) {
                <p class="fine">
                  By creating an account you agree to buy and sell fairly and honestly on FarmDirect.
                </p>
              }
            </form>

          }

          <p class="help">Need help? <a routerLink="/contact">Contact our support team</a></p>

          @if (debugMode) {
            <div class="demo-box">
              <div class="demo-box__head">
                <span class="demo-badge">Developer debug mode</span>
                <h3>Try a demo account</h3>
                <p>Explore dashboards, orders, produce management and KYC.</p>
              </div>
              <div class="demo-box__buttons">
                <button type="button" class="btn-demo" (click)="loginAsDemo('customer')">
                  <span class="role-icon">🛒</span>
                  <div>
                    <strong>Customer</strong>
                    <small>Ngozi Adebayo · Lekki Phase 1</small>
                  </div>
                </button>
                <button type="button" class="btn-demo" (click)="loginAsDemo('farmer')">
                  <span class="role-icon">🚜</span>
                  <div>
                    <strong>Farmer</strong>
                    <small>Segun Adeleke · Ogun Valley</small>
                  </div>
                </button>
                <button type="button" class="btn-demo" (click)="loginAsDemo('admin')">
                  <span class="role-icon">🛡️</span>
                  <div>
                    <strong>Administrator</strong>
                    <small>FarmDirect HQ</small>
                  </div>
                </button>
              </div>
            </div>
          }
        </div>
      </div>
    </section>
  `,
  styles: `
    :host {
      --accent: #059669;
      --accent-dark: #047857;
      --field-bg: #f8faf6;
      display: block;
    }

    .auth {
      display: grid;
      /* Two equal halves, so neither side swamps the other on wide screens. */
      grid-template-columns: minmax(0, 1fr) minmax(460px, 1fr);
      /* The page has no shop header (the route is "bare"), so fill the screen. */
      min-height: 100dvh;
      width: 100%;
      background: var(--cream);
      overflow-x: hidden;
    }

    /* ---------- Brand panel ---------- */
    /* Full-bleed farm photo with the text in a frosted-glass card over it. */
    .auth__visual {
      position: relative;
      display: flex;
      align-items: flex-end;
      justify-content: center;
      padding: clamp(24px, 3.5vw, 56px);
      background: var(--green-900);
      color: var(--white);
      overflow: hidden;
    }

    .auth__photo {
      position: absolute;
      inset: 0;
    }

    .auth__photo img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: center 18%;
    }

    /* A light shade at the bottom only, so the glass has something to frost. */
    .auth__photo::after {
      content: '';
      position: absolute;
      inset: 0;
      background: linear-gradient(180deg, rgba(10, 26, 16, 0) 35%, rgba(10, 26, 16, 0.35) 100%);
    }

    .auth__visual-inner {
      position: relative;
      width: 100%;
      max-width: 560px;
      padding: clamp(24px, 2.6vw, 36px);
      border-radius: 24px;
      background: linear-gradient(160deg, rgba(255, 255, 255, 0.2) 0%, rgba(255, 255, 255, 0.06) 100%),
        rgba(14, 34, 22, 0.38);
      border: 1px solid rgba(255, 255, 255, 0.24);
      box-shadow:
        0 24px 60px -20px rgba(0, 0, 0, 0.45),
        inset 0 1px 0 rgba(255, 255, 255, 0.28);
      backdrop-filter: blur(20px) saturate(150%);
      -webkit-backdrop-filter: blur(20px) saturate(150%);
    }

    .auth__kicker {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 14px;
      border-radius: 999px;
      background: rgba(207, 232, 110, 0.16);
      border: 1px solid rgba(207, 232, 110, 0.4);
      color: var(--lime);
      font-size: 0.78rem;
      font-weight: 600;
      letter-spacing: 0.02em;
    }

    .auth__visual h2 {
      margin: 20px 0 14px;
      font-size: clamp(1.85rem, 3.2vw, 2.6rem);
      font-weight: 800;
      line-height: 1.2;
    }

    .auth__lede {
      font-size: 1rem;
      line-height: 1.55;
      opacity: 0.88;
      max-width: 44ch;
    }

    .auth__perks {
      display: grid;
      gap: 16px;
      margin: 28px 0;
    }

    .auth__perks li {
      display: flex;
      gap: 14px;
      align-items: flex-start;
    }

    .auth__perks li > span {
      display: grid;
      place-items: center;
      flex: none;
      width: 38px;
      height: 38px;
      border-radius: 10px;
      background: rgba(255, 255, 255, 0.12);
      color: var(--lime);
    }

    .auth__perks strong {
      display: block;
      font-size: 0.95rem;
    }

    .auth__perks small {
      display: block;
      font-size: 0.83rem;
      opacity: 0.78;
    }

    .auth__quote {
      margin: 0;
      padding: 16px 20px;
      border-radius: 16px;
      background: rgba(255, 255, 255, 0.1);
      border: 1px solid rgba(255, 255, 255, 0.18);
    }

    .auth__quote blockquote {
      margin: 0;
      font-size: 0.92rem;
      font-style: italic;
      line-height: 1.5;
    }

    .auth__quote figcaption {
      margin-top: 8px;
      font-size: 0.78rem;
      color: var(--lime);
    }

    /* ---------- Form side ---------- */
    .auth__main {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: clamp(24px, 3.5vw, 64px);
      min-height: 100%;
      width: 100%;
      min-width: 0;
      box-sizing: border-box;
      background: var(--cream);
    }

    .auth__card {
      width: 100%;
      max-width: 420px;
      min-width: 0;
      margin: auto;
      box-sizing: border-box;
      padding: clamp(20px, 2.5vw, 30px);
      border-radius: var(--radius-lg);
      background: var(--white);
      box-shadow:
        0 1px 3px rgba(18, 40, 26, 0.05),
        0 20px 45px -15px rgba(18, 40, 26, 0.12);
    }

    .auth__back {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      margin-bottom: 14px;
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--muted);
    }

    .auth__back:hover {
      color: var(--ink);
    }

    .auth__head h1 {
      font-size: clamp(1.4rem, 2.4vw, 1.65rem);
      font-weight: 800;
    }

    .auth__head p {
      margin-top: 4px;
      color: var(--muted);
      font-size: 0.86rem;
    }

    /* Tabs */
    .tabs {
      position: relative;
      display: grid;
      grid-template-columns: 1fr 1fr;
      margin: 18px 0 16px;
      padding: 4px;
      border-radius: 10px;
      background: var(--cream);
    }

    .tabs button {
      position: relative;
      z-index: 1;
      padding: 7px 10px;
      border-radius: 8px;
      font-size: 0.84rem;
      font-weight: 600;
      color: var(--muted);
      transition: color 0.2s;
    }

    .tabs button.is-active {
      color: var(--ink);
    }

    .tabs__glider {
      position: absolute;
      top: 4px;
      bottom: 4px;
      left: 4px;
      width: calc(50% - 4px);
      border-radius: 9px;
      background: var(--white);
      box-shadow: 0 1px 3px rgba(18, 40, 26, 0.12);
      transition: transform 0.25s cubic-bezier(0.4, 0, 0.2, 1);
    }

    .tabs__glider.is-right {
      transform: translateX(100%);
    }

    /* Alerts */
    .alert {
      display: flex;
      gap: 10px;
      align-items: flex-start;
      margin-bottom: 16px;
      padding: 12px 14px;
      border-radius: 10px;
      font-size: 0.85rem;
      line-height: 1.45;
    }

    .alert app-icon {
      margin-top: 1px;
    }

    .alert a {
      font-weight: 600;
      text-decoration: underline;
    }

    .alert--info {
      background: #fffbeb;
      border: 1px solid #fde68a;
      color: #92400e;
    }

    .alert--bad {
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #991b1b;
    }

    .alert--good {
      background: #ecfdf5;
      border: 1px solid #a7f3d0;
      color: #065f46;
    }

    .confirm-link-btn {
      margin-left: 6px;
      font-weight: 700;
      color: var(--accent-dark);
      text-decoration: underline;
      background: none;
      border: none;
      cursor: pointer;
      padding: 0;
    }

    .confirm-email-chip {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 12px 14px;
      border-radius: 12px;
      background: var(--cream);
      border: 1.5px solid var(--line);
      font-size: 0.88rem;
      color: var(--ink);
      min-width: 0;
      word-break: break-all;
    }

    .confirm-email-chip app-icon {
      color: var(--accent);
      flex-shrink: 0;
    }

    .confirm-email-chip__text {
      flex: 1;
      font-weight: 600;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .confirm-email-chip__edit {
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--accent-dark);
      text-decoration: underline;
      cursor: pointer;
      background: none;
      border: none;
      padding: 0;
    }

    .confirm-email-chip__edit:hover {
      color: var(--green-900);
    }

    .field-hint {
      margin-top: 6px;
      font-size: 0.78rem;
      color: var(--muted);
      line-height: 1.4;
    }

    .demo-code-note {
      display: block;
      margin-top: 4px;
      font-weight: 600;
      color: var(--accent-dark);
    }

    /* ---------- Confirmation code boxes ---------- */
    .otp {
      position: relative;
      display: grid;
      grid-template-columns: repeat(6, minmax(0, 1fr));
      gap: 8px;
    }

    /* The real input covers all boxes but is invisible; taps go to it. */
    .otp__input {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      opacity: 0;
      border: 0;
      font-size: 16px; /* stops iPhones zooming in */
      cursor: text;
    }

    .otp__box {
      display: grid;
      place-items: center;
      height: 52px;
      border: 1.5px solid var(--line);
      border-radius: 10px;
      background: var(--field-bg);
      font-family: var(--font-display);
      font-size: 1.4rem;
      font-weight: 800;
      color: var(--ink);
      transition:
        border-color 0.15s,
        background 0.15s;
      pointer-events: none;
    }

    .otp__box.is-filled {
      background: var(--white);
      border-color: #c9cfc2;
    }

    .otp__box.is-active {
      border-color: var(--accent);
      background: var(--white);
    }

    /* Blinking cursor in the box that's next to fill. */
    .otp__box.is-active:empty::after,
    .otp__box.is-active:not(.is-filled)::after {
      content: '';
      width: 2px;
      height: 22px;
      border-radius: 2px;
      background: var(--accent);
      animation: otp-blink 1s step-end infinite;
    }

    .otp.has-error .otp__box.is-filled {
      border-color: #fca5a5;
    }

    @keyframes otp-blink {
      50% {
        opacity: 0;
      }
    }

    .resend-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding-top: 4px;
      font-size: 0.85rem;
      color: var(--muted);
    }

    .resend-btn {
      font-size: 0.85rem;
      font-weight: 700;
      color: var(--accent-dark);
      background: none;
      border: none;
      cursor: pointer;
      padding: 4px 8px;
      border-radius: 6px;
      transition: background 0.15s, color 0.15s;
    }

    .resend-btn:hover:not(:disabled) {
      background: var(--cream);
      color: var(--green-900);
      text-decoration: underline;
    }

    .resend-btn:disabled {
      color: var(--muted);
      cursor: not-allowed;
      text-decoration: none;
      opacity: 0.7;
    }

    /* Form */
    .auth-form {
      display: grid;
      gap: 12px;
      width: 100%;
      max-width: 100%;
      min-width: 0;
      box-sizing: border-box;
    }

    .auth-form .alert {
      margin-bottom: 0;
    }

    .roles {
      margin: 0;
      padding: 0;
      border: 0;
      min-width: 0;
      width: 100%;
      max-width: 100%;
      box-sizing: border-box;
    }

    .roles legend,
    .field label {
      display: block;
      margin-bottom: 5px;
      padding: 0;
      font-size: 0.78rem;
      font-weight: 600;
      color: #2f3a33;
    }

    .roles__grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 10px;
      width: 100%;
      min-width: 0;
      box-sizing: border-box;
    }

    .roles__grid button {
      position: relative;
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 36px 12px 12px;
      border: 1.5px solid var(--line);
      border-radius: 10px;
      text-align: left;
      min-width: 0;
      width: 100%;
      box-sizing: border-box;
      overflow: hidden;
      word-break: break-word;
      transition:
        border-color 0.15s,
        background 0.15s,
        box-shadow 0.15s;
    }

    .roles__grid button:hover {
      border-color: #c3c9bb;
    }

    .roles__grid button.is-chosen {
      border-color: var(--accent);
      background: #f0fdf7;
    }

    .roles__icon {
      display: grid;
      place-items: center;
      flex: none;
      width: 36px;
      height: 36px;
      border-radius: 10px;
      background: var(--cream);
      color: var(--green-900);
    }

    .is-chosen .roles__icon {
      background: var(--accent);
      color: var(--white);
    }

    .roles__grid strong {
      font-size: 0.9rem;
    }

    .roles__grid small {
      font-size: 0.75rem;
      color: var(--muted);
      line-height: 1.35;
    }

    .roles__tick {
      position: absolute;
      top: 50%;
      right: 8px;
      margin-top: -9px;
      display: grid;
      place-items: center;
      width: 18px;
      height: 18px;
      border-radius: 50%;
      background: var(--accent);
      color: var(--white);
      opacity: 0;
      transform: scale(0.6);
      transition:
        opacity 0.15s,
        transform 0.15s;
    }

    .is-chosen .roles__tick {
      opacity: 1;
      transform: scale(1);
    }

    /* Fields stacked one per line, full width (farm name and location). */
    .field-stack {
      display: grid;
      gap: 12px;
    }

    .field-row {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      gap: 12px;
      width: 100%;
      min-width: 0;
      box-sizing: border-box;
    }

    .field {
      min-width: 0;
      width: 100%;
      max-width: 100%;
      box-sizing: border-box;
    }

    .field__control {
      display: flex;
      align-items: center;
      gap: 9px;
      height: 42px;
      padding: 0 12px;
      border: 1.5px solid var(--line);
      border-radius: 10px;
      background: var(--field-bg);
      color: #8a938c;
      width: 100%;
      min-width: 0;
      max-width: 100%;
      box-sizing: border-box;
      transition:
        border-color 0.15s,
        box-shadow 0.15s,
        background 0.15s;
    }

    .field__control:hover {
      border-color: #c9cfc2;
    }

    .field__control:focus-within {
      border-color: var(--accent);
      background: var(--white);
      outline: none !important;
      box-shadow: none !important;
      color: var(--accent);
    }

    .field__control input {
      flex: 1;
      min-width: 0;
      width: 100%;
      height: 100%;
      padding: 0;
      border: 0;
      outline: 0;
      background: transparent;
      font-size: 0.92rem;
      color: var(--ink);
      box-sizing: border-box;
    }

    .field__control input::placeholder {
      color: #a3aba5;
    }

    .field__toggle {
      display: grid;
      place-items: center;
      width: 32px;
      height: 32px;
      margin-right: -6px;
      border-radius: 8px;
      color: #7b847d;
    }

    .field__toggle:hover {
      background: var(--cream);
      color: var(--ink);
    }

    /* Password strength */
    .strength {
      display: grid;
      grid-template-columns: repeat(3, 1fr) auto;
      gap: 6px;
      align-items: center;
      margin-top: 8px;
    }

    .strength span {
      height: 4px;
      border-radius: 999px;
      background: var(--sand);
      transition: background 0.2s;
    }

    .strength small {
      min-width: 9ch;
      text-align: right;
      font-size: 0.74rem;
      color: var(--muted);
    }

    .strength[data-level='1'] span:nth-child(1) {
      background: #dc2626;
    }

    .strength[data-level='2'] span:nth-child(-n + 2) {
      background: #d97706;
    }

    .strength[data-level='3'] span {
      background: var(--accent);
    }

    .auth-submit {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      width: 100%;
      height: 44px;
      margin-top: 2px;
      border-radius: 10px;
      background: var(--green-900);
      color: var(--white);
      font-weight: 700;
      font-size: 0.92rem;
      transition:
        background 0.15s,
        transform 0.15s,
        box-shadow 0.15s;
    }

    .auth-submit app-icon {
      transition: transform 0.15s;
    }

    .auth-submit:hover:not(:disabled) {
      background: var(--green-800);
      box-shadow: 0 10px 24px -10px rgba(18, 40, 26, 0.6);
    }

    .auth-submit:hover:not(:disabled) app-icon {
      transform: translateX(3px);
    }

    .auth-submit:active:not(:disabled) {
      transform: translateY(1px);
    }

    .auth-submit:disabled {
      opacity: 0.7;
      cursor: progress;
    }

    .spinner {
      width: 16px;
      height: 16px;
      border: 2px solid rgba(255, 255, 255, 0.35);
      border-top-color: var(--white);
      border-radius: 50%;
      animation: spin 0.7s linear infinite;
    }

    .fine {
      margin-top: -4px;
      font-size: 0.72rem;
      line-height: 1.4;
      color: var(--muted);
      text-align: center;
    }

    .switch,
    .help {
      text-align: center;
      font-size: 0.84rem;
      color: var(--muted);
    }

    .switch {
      margin-top: 16px;
      padding-top: 14px;
      border-top: 1px solid var(--line);
    }

    .switch button,
    .help a {
      font-weight: 700;
      color: var(--accent-dark);
    }

    .switch button:hover,
    .help a:hover {
      text-decoration: underline;
    }

    .help {
      margin-top: 14px;
      padding-top: 12px;
      border-top: 1px solid var(--line);
      font-size: 0.82rem;
    }

    /* ---------- Demo accounts ---------- */
    .demo-box {
      margin-top: 24px;
      padding: 18px;
      border: 1px dashed #c9cfc2;
      border-radius: var(--radius);
      background: var(--field-bg);
    }

    .demo-box__head {
      text-align: center;
      margin-bottom: 14px;
    }

    .demo-badge {
      display: inline-block;
      padding: 3px 10px;
      margin-bottom: 6px;
      font-size: 0.68rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      background: var(--lime);
      color: var(--green-900);
      border-radius: 999px;
    }

    .demo-box__head h3 {
      font-size: 1rem;
      font-weight: 700;
    }

    .demo-box__head p {
      font-size: 0.8rem;
      color: var(--muted);
    }

    .demo-box__buttons {
      display: grid;
      gap: 8px;
    }

    .btn-demo {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 14px;
      border: 1px solid var(--line);
      border-radius: 10px;
      background: var(--white);
      text-align: left;
      transition:
        border-color 0.15s,
        transform 0.15s;
    }

    .btn-demo:hover {
      border-color: var(--accent);
      transform: translateY(-1px);
    }

    .role-icon {
      font-size: 1.35rem;
      line-height: 1;
    }

    .btn-demo strong {
      display: block;
      font-size: 0.86rem;
    }

    .btn-demo small {
      display: block;
      font-size: 0.74rem;
      color: var(--muted);
    }

    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }

    /* ---------- Success screen (after the email code is accepted) ---------- */
    .auth__card {
      position: relative;
    }

    .success {
      position: absolute;
      inset: 0;
      z-index: 5;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 28px;
      border-radius: inherit;
      background: var(--white);
      text-align: center;
      animation: success-in 0.3s ease-out both;
    }

    .success__mark {
      width: 84px;
      height: 84px;
      margin-bottom: 14px;
      stroke-linecap: round;
      stroke-linejoin: round;
      animation: success-pop 0.45s 0.55s ease-out both;
    }

    /* The circle draws itself, then the tick, then a little bounce. */
    .success__circle {
      stroke: var(--accent);
      stroke-width: 3;
      stroke-dasharray: 151;
      stroke-dashoffset: 151;
      fill: #f0fdf7;
      animation: success-draw 0.6s ease-out forwards;
    }

    .success__tick {
      stroke: var(--accent);
      stroke-width: 4;
      stroke-dasharray: 36;
      stroke-dashoffset: 36;
      animation: success-draw 0.35s 0.5s ease-out forwards;
    }

    .success h2 {
      font-size: 1.45rem;
      font-weight: 800;
      animation: success-up 0.4s 0.7s ease-out both;
    }

    .success p {
      color: var(--muted);
      font-size: 0.9rem;
      animation: success-up 0.4s 0.8s ease-out both;
    }

    .success__next {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      margin-top: 14px;
      font-size: 0.82rem !important;
      animation-delay: 1s !important;
    }

    .success .spinner--dark {
      width: 14px;
      height: 14px;
      border-color: rgba(18, 40, 26, 0.15);
      border-top-color: var(--accent);
    }

    @keyframes success-in {
      from { opacity: 0; }
    }

    @keyframes success-draw {
      to { stroke-dashoffset: 0; }
    }

    @keyframes success-pop {
      0% { transform: scale(1); }
      50% { transform: scale(1.08); }
      100% { transform: scale(1); }
    }

    @keyframes success-up {
      from { opacity: 0; transform: translateY(8px); }
    }

    @media (prefers-reduced-motion: reduce) {
      .success,
      .success__mark,
      .success h2,
      .success p {
        animation: none;
      }

      .success__circle,
      .success__tick {
        animation: none;
        stroke-dashoffset: 0;
      }
    }

    .steps--reset {
      margin: 18px 0 14px;
    }

    /* ---------- Forgot password link ---------- */
    .field__label-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
    }

    .forgot-link {
      margin-bottom: 5px;
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--accent-dark);
    }

    .forgot-link:hover {
      text-decoration: underline;
    }

    /* ---------- Sign-up steps ---------- */
    .steps {
      display: grid;
      gap: 8px;
    }

    .steps__label {
      font-size: 0.78rem;
      color: var(--muted);
    }

    .steps__label strong {
      color: var(--ink);
    }

    .steps__bar {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 6px;
    }

    .steps__bar span {
      height: 4px;
      border-radius: 999px;
      background: var(--line);
      transition: background 0.2s;
    }

    .steps__bar span.is-done {
      background: var(--accent);
    }

    .roles__text {
      display: grid;
      gap: 1px;
      min-width: 0;
    }

    .auth-actions {
      display: flex;
      gap: 10px;
    }

    .auth-actions .auth-submit {
      flex: 1;
    }

    .auth-back-step {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      height: 44px;
      margin-top: 2px;
      padding: 0 16px;
      border: 1.5px solid var(--line);
      border-radius: 10px;
      background: var(--white);
      font-weight: 600;
      font-size: 0.9rem;
      color: var(--ink);
      transition: border-color 0.15s, background 0.15s;
    }

    .auth-back-step:hover:not(:disabled) {
      border-color: #c3c9bb;
      background: var(--cream);
    }

    .auth-back-step:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    /* ---------- Responsive Breakpoints ---------- */
    /* Big screens: let the text and the form grow a little so they don't look lost. */
    @media (min-width: 1600px) {
      .auth__card {
        max-width: 440px;
      }

      .auth__visual-inner {
        max-width: 640px;
      }

      .auth__visual h2 {
        font-size: 3rem;
      }

      .auth__lede {
        font-size: 1.1rem;
      }
    }

    @media (max-width: 1120px) and (min-width: 901px) {
      .auth {
        grid-template-columns: minmax(0, 1fr) minmax(440px, 490px);
      }

      .auth__visual {
        padding: 24px;
      }

      .auth__visual-inner {
        padding: 24px;
      }

      .auth__main {
        padding: 24px 20px;
      }

      .auth__card {
        max-width: 420px;
        padding: 22px 20px;
      }

      .auth__perks {
        gap: 12px;
        margin: 20px 0;
      }

      .auth__quote {
        display: none;
      }
    }

    @media (max-width: 900px) {
      .auth {
        grid-template-columns: 1fr;
        min-height: auto;
      }

      .auth__visual {
        text-align: center;
      }

      .auth__visual {
        padding: 72px 16px 18px;
      }

      .auth__visual-inner {
        max-width: 520px;
        margin: 0 auto;
        padding: 16px 20px 20px;
        border-radius: 20px;
      }

      .auth__perks,
      .auth__quote,
      .auth__lede {
        display: none;
      }

      .auth__visual h2 {
        font-size: 1.65rem;
        margin: 10px 0 0;
      }

      .auth__main {
        align-items: center;
        justify-content: center;
        padding: 24px 16px 40px;
        background:
          radial-gradient(circle at 50% 0%, rgba(207, 232, 110, 0.28), transparent 55%),
          var(--cream);
      }

      .auth__card {
        max-width: 420px;
        margin: 0 auto;
        padding: 24px 20px;
      }
    }

    @media (max-width: 560px) {
      .auth__visual {
        display: none;
      }

      .auth__main {
        padding: 16px 12px 32px;
        align-items: stretch;
      }

      .auth__card {
        max-width: 100%;
        padding: 20px 14px;
        border-radius: 16px;
        box-shadow: 0 4px 20px rgba(18, 40, 26, 0.08);
      }

      .auth__head h1 {
        font-size: 1.45rem;
      }

      .field-row {
        grid-template-columns: 1fr;
        gap: 10px;
      }

      .field__control {
        height: 46px;
      }

      .field__control input {
        font-size: 1rem;
      }

      .auth-submit {
        height: 46px;
      }

      .tabs {
        margin: 18px 0 16px;
      }

      .tabs button {
        padding: 9px 8px;
        font-size: 0.85rem;
      }
    }

    @media (max-height: 720px) and (min-width: 861px) {
      .auth__visual {
        padding-top: 20px;
        padding-bottom: 20px;
      }

      .auth__perks {
        margin: 14px 0;
        gap: 8px;
      }

      .auth__quote {
        display: none;
      }

      .auth__card {
        padding: 22px 28px;
      }

      .auth-form {
        gap: 12px;
      }
    }
  `,
})
export class Login implements OnInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly supabase = inject(Supabase);
  protected readonly debugMode = environment.debug;
  protected readonly img = IMAGES;

  /** "?next=basket" sends a customer back to finish their order. */
  readonly next = input<string>();
  /** "?error=suspended" displays account suspension message. */
  readonly errorParam = input<string>('', { alias: 'error' });
  /** "?reason=inactivity" displays session inactivity timeout message. */
  readonly reason = input<string>();
  /** From route data: the /signup route opens on the "create account" tab. */
  readonly start = input<'in' | 'up'>('in');

  protected readonly mode = signal<'in' | 'up' | 'confirm' | 'forgot'>('in');
  /** Forgot password: first ask for the email, then the code and new password. */
  protected readonly resetStep = signal<'email' | 'code' | 'password'>('email');
  protected readonly resetTitles = ['Your email', 'Enter code', 'New password'];
  protected readonly resetStepNumber = computed(
    () => ({ email: 1, code: 2, password: 3 })[this.resetStep()],
  );
  protected readonly role = signal<'customer' | 'farmer'>('customer');
  /** Which sign-up step is showing: 1 who you are, 2 your details, 3 email & password. */
  protected readonly upStep = signal<1 | 2 | 3>(1);
  protected readonly stepTitles = ['Who are you?', 'Your details', 'Secure your account'];
  protected readonly name = signal('');
  protected readonly farmName = signal('');
  protected readonly farmLocation = signal('');
  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly showPassword = signal(false);

  /* --- Email Confirmation Code (OTP) State --- */
  protected readonly confirmationCode = signal('');
  /** Set once the email code is accepted: shows the success screen. */
  protected readonly verified = signal<{
    name: string;
    destination: string;
    title?: string;
    message?: string;
  } | null>(null);
  /** Supabase sends 6-digit email codes by default (Auth → Email OTP length). */
  protected readonly codeLength = 6;
  protected readonly codeSlots = Array.from({ length: this.codeLength }, (_, i) => i);
  protected readonly codeFocused = signal(false);
  /** The box the next digit goes into (the last one once all are filled). */
  protected readonly activeSlot = computed(() =>
    Math.min(this.confirmationCode().length, this.codeLength - 1),
  );
  protected readonly demoCodeHint = signal('');
  protected readonly resendCooldown = signal(0);
  protected readonly resendMessage = signal('');
  protected readonly resendBusy = signal(false);
  private cooldownTimer: ReturnType<typeof setInterval> | null = null;
  /** Hides the "new code sent" message after a few seconds. */
  private resendMessageTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly confirmEmail = signal(false);

  constructor() {
    void this.auth.ready.then(() => {
      if (this.auth.profile()) {
        void this.router.navigateByUrl(this.postLoginDestination());
      }
    });
  }

  /** Returns a safe in-app destination when "?next=..." is set. */
  private safeNextUrl(): string | null {
    const raw = (this.next() ?? '').trim();
    if (!raw) return null;
    if (raw === 'basket') return '/basket';
    if (raw.startsWith('/') && !raw.startsWith('//')) return raw;
    return null;
  }

  private postLoginDestination(): string {
    const nextUrl = this.safeNextUrl();
    const role = this.auth.profile()?.role;
    if (nextUrl && (role === 'customer' || nextUrl.startsWith('/payment/'))) {
      return nextUrl;
    }
    return this.auth.homePath();
  }

  ngOnInit(): void {
    this.mode.set(this.start() === 'up' ? 'up' : 'in');
  }

  ngOnDestroy(): void {
    if (this.resendMessageTimer) clearTimeout(this.resendMessageTimer);
    if (this.cooldownTimer) {
      clearInterval(this.cooldownTimer);
      this.cooldownTimer = null;
    }
  }

  /** 0 = empty, 1 = too short, 2 = good, 3 = strong. */
  protected strength(): number {
    const p = this.password();
    if (!p) return 0;
    if (p.length < 8) return 1;
    let score = 1;
    if (/[A-Z]/.test(p) && /[a-z]/.test(p)) score++;
    if (/\d/.test(p) || /[^A-Za-z0-9]/.test(p)) score++;
    return Math.min(score, 3);
  }

  protected strengthLabel(): string {
    return ['At least 8 characters', 'Too short', 'Good', 'Strong'][this.strength()];
  }

  protected setMode(mode: 'in' | 'up' | 'confirm' | 'forgot'): void {
    if (mode === 'up' && this.mode() !== 'up') this.upStep.set(1);
    this.mode.set(mode);
    this.error.set('');
    this.resendMessage.set('');
    this.confirmationCode.set('');
  }

  /** Opens "Forgot password", keeping any email already typed. */
  protected startForgot(): void {
    this.resetStep.set('email');
    this.password.set('');
    this.setMode('forgot');
    setTimeout(() => document.getElementById('reset-email')?.focus());
  }

  /** Emails a reset code. `again` is true for "Resend code". */
  protected async sendResetCode(again = false): Promise<void> {
    this.error.set('');
    this.resendMessage.set('');
    this.busy.set(true);
    try {
      const res = await this.auth.sendPasswordReset(this.email());
      if (res.error) return this.error.set(res.error);
      if (res.demoCode) this.demoCodeHint.set(res.demoCode);
      this.confirmationCode.set('');
      this.password.set('');
      this.resetStep.set('code');
      this.startResendCooldown(60);
      if (again) {
        this.resendMessage.set('A new code has been sent to your email.');
        if (this.resendMessageTimer) clearTimeout(this.resendMessageTimer);
        this.resendMessageTimer = setTimeout(() => this.resendMessage.set(''), 4000);
      }
      setTimeout(() => document.getElementById('auth-code')?.focus());
    } finally {
      this.busy.set(false);
    }
  }

  /** Step 2: checks the emailed code, celebrates briefly, then asks for the new password. */
  protected async checkResetCode(): Promise<void> {
    this.error.set('');
    this.resendMessage.set('');
    if (this.confirmationCode().length < this.codeLength) {
      return this.error.set(`Enter the ${this.codeLength}-digit code from your email.`);
    }

    this.busy.set(true);
    try {
      const error = await this.auth.verifyResetCode(this.email(), this.confirmationCode());
      if (error) {
        const badCode = /expired|invalid|token|otp/i.test(error);
        this.error.set(
          badCode
            ? 'That code is wrong or has expired. Check your latest email, or tap "Resend code".'
            : error,
        );
        if (badCode) this.clearCodeSoon();
        return;
      }

      this.verified.set({
        name: '',
        destination: '',
        title: 'Code verified',
        message: 'Now choose your new password.',
      });
      await new Promise((resolve) => setTimeout(resolve, 1600));
      this.verified.set(null);
      this.password.set('');
      this.resetStep.set('password');
      setTimeout(() => document.getElementById('reset-password')?.focus());
    } finally {
      this.busy.set(false);
    }
  }

  /** Step 3: saves the new password, then goes to the person's account. */
  protected async saveNewPassword(): Promise<void> {
    this.error.set('');
    if (this.password().length < 8) {
      return this.error.set('Your new password needs at least 8 characters.');
    }

    this.busy.set(true);
    try {
      const error = await this.auth.setNewPassword(this.password());
      if (error) return this.error.set(error);

      const profile = this.auth.profile();
      this.verified.set({
        name: (profile?.name ?? '').split(/\s+/)[0],
        title: 'Password updated',
        message: 'Your new password is saved and you are signed in.',
        destination: profile?.role === 'farmer' ? 'your farm dashboard' : 'your account',
      });
      await new Promise((resolve) => setTimeout(resolve, 2600));
      await this.router.navigateByUrl(this.auth.homePath());
    } finally {
      this.busy.set(false);
    }
  }

  /** Goes back one sign-up step, keeping what was typed. */
  protected prevStep(): void {
    this.error.set('');
    const step = this.upStep();
    if (step > 1) this.goToStep((step - 1) as 1 | 2);
  }

  /** Checks the current sign-up step. Returns an error message, or '' if it's fine. */
  private stepError(step: 1 | 2 | 3): string {
    if (step === 2) {
      if (!sanitizeText(this.name(), 120)) return 'Enter your full name.';
      if (this.role() === 'farmer' && sanitizeText(this.farmName(), 120).length < 2) {
        return 'Enter your farm name.';
      }
    }
    return '';
  }

  private goToStep(step: 1 | 2 | 3): void {
    this.upStep.set(step);
    // Put the cursor in the first field of the new step.
    const firstField = { 1: '', 2: 'auth-name', 3: 'auth-email' }[step];
    if (firstField && typeof document !== 'undefined') {
      setTimeout(() => document.getElementById(firstField)?.focus());
    }
  }

  protected async submit(): Promise<void> {
    // Sign-up is split into steps: check this one and move on until the last.
    if (this.mode() === 'up' && this.upStep() < 3) {
      const step = this.upStep() as 1 | 2;
      const problem = this.stepError(step);
      this.error.set(problem);
      if (!problem) this.goToStep((step + 1) as 2 | 3);
      return;
    }

    const email = sanitizeEmail(this.email());
    const password = this.password();
    this.error.set('');
    this.resendMessage.set('');

    if (!email || !/^\S+@\S+\.\S+$/.test(email)) {
      return this.error.set('Enter a valid email address.');
    }
    if (!password || password.trim().length < 8) {
      return this.error.set('Your password needs at least 8 characters.');
    }

    this.busy.set(true);
    try {
      if (this.mode() === 'in') {
        const error = await this.auth.signIn(email, password);
        if (error) {
          if (/email not confirmed/i.test(error) || /not confirmed/i.test(error)) {
            this.error.set(
              'Your email is not confirmed yet. Please enter the confirmation code sent to your email.',
            );
            this.setMode('confirm');
            this.startResendCooldown(30);
            return;
          }
          return this.error.set(error);
        }
      } else {
        // Name and farm are on step 2: if something is wrong there, go back to it.
        const detailsProblem = this.stepError(2);
        if (detailsProblem) {
          this.goToStep(2);
          return this.error.set(detailsProblem);
        }
        const fullName = sanitizeText(this.name(), 120);
        const farm = sanitizeText(this.farmName(), 120);
        const location = sanitizeText(this.farmLocation(), 160);

        const result = await this.auth.signUp({
          email,
          password,
          fullName,
          role: this.role(),
          farmName: farm,
          farmLocation: location,
        });
        if (result.error) return this.error.set(result.error);
        if (result.demoCode) {
          this.demoCodeHint.set(result.demoCode);
        }
        // Only ask for a code when Supabase actually emailed one.
        if (result.confirmEmail) {
          this.setMode('confirm');
          this.startResendCooldown(30);
          return;
        }
      }

      await this.router.navigateByUrl(this.postLoginDestination());
    } finally {
      this.busy.set(false);
    }
  }

  /** Verifies the email confirmation code entered by the customer. */
  /** Keeps only digits, and checks the code as soon as all of them are in. */
  protected onCodeInput(input: HTMLInputElement): void {
    const digits = input.value.replace(/\D/g, '').slice(0, this.codeLength);
    input.value = digits;
    this.confirmationCode.set(digits);
    this.error.set('');
    if (digits.length === this.codeLength && !this.busy()) {
      if (this.mode() === 'confirm') {
        void this.verifyCode();
      } else if (this.mode() === 'forgot' && this.resetStep() === 'code') {
        void this.checkResetCode();
      }
    }
  }

  protected async verifyCode(): Promise<void> {
    const email = sanitizeEmail(this.email());
    const code = this.confirmationCode().trim();
    this.error.set('');
    this.resendMessage.set('');

    if (!email) {
      return this.error.set('Email is missing. Please return to sign up.');
    }
    if (!code) {
      return this.error.set('Please enter the confirmation code from your email.');
    }

    this.busy.set(true);
    try {
      const res = await this.auth.verifySignUpCode(email, code);
      if (res.error) {
        this.error.set(
          /expired|invalid|token/i.test(res.error)
            ? 'That code is wrong or has expired. Check your latest email, or tap "Resend code".'
            : res.error,
        );
        this.clearCodeSoon();
        return;
      }

      // Show the "You're all set" screen for a moment, then go on.
      const profile = this.auth.profile();
      const destinationUrl = this.postLoginDestination();
      const toBasket = destinationUrl === '/basket';
      this.verified.set({
        name: (profile?.name ?? '').split(/\s+/)[0],
        destination: toBasket
          ? 'your basket'
          : destinationUrl.startsWith('/payment/')
            ? 'confirm your payment'
            : profile?.role === 'farmer'
              ? 'your farm dashboard'
              : 'your account',
      });
      await new Promise((resolve) => setTimeout(resolve, 2600));
      await this.router.navigateByUrl(destinationUrl);
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * After a wrong or expired code: leave it on screen (in red) for a moment so
   * the person sees what happened, then empty the boxes and put the cursor back
   * in the first one, ready to try again.
   */
  private clearCodeSoon(): void {
    const wrongCode = this.confirmationCode();
    setTimeout(() => {
      // Skip if they already started typing a new code.
      if (this.confirmationCode() !== wrongCode) return;
      this.confirmationCode.set('');
      const input = document.getElementById('auth-code') as HTMLInputElement | null;
      if (input) {
        input.value = '';
        input.focus();
      }
    }, 1200);
  }

  /** Requests a fresh confirmation code to be sent to the user's email. */
  protected async resendCode(): Promise<void> {
    const email = sanitizeEmail(this.email());
    if (!email) {
      return this.error.set('Please enter your email address.');
    }

    this.resendBusy.set(true);
    this.error.set('');
    try {
      const res = await this.auth.resendSignUpCode(email);
      if (res.error) {
        return this.error.set(res.error);
      }
      if (res.demoCode) {
        this.demoCodeHint.set(res.demoCode);
      }
      this.resendMessage.set('A new confirmation code has been sent to your email.');
      if (this.resendMessageTimer) clearTimeout(this.resendMessageTimer);
      this.resendMessageTimer = setTimeout(() => this.resendMessage.set(''), 4000);
      this.startResendCooldown(45);
      // The old code no longer works: empty the boxes for the new one.
      this.confirmationCode.set('');
      const input = document.getElementById('auth-code') as HTMLInputElement | null;
      if (input) {
        input.value = '';
        input.focus();
      }
    } finally {
      this.resendBusy.set(false);
    }
  }

  private startResendCooldown(seconds: number): void {
    if (this.cooldownTimer) {
      clearInterval(this.cooldownTimer);
    }
    this.resendCooldown.set(seconds);
    this.cooldownTimer = setInterval(() => {
      const current = this.resendCooldown();
      if (current <= 1) {
        this.resendCooldown.set(0);
        if (this.cooldownTimer) {
          clearInterval(this.cooldownTimer);
          this.cooldownTimer = null;
        }
      } else {
        this.resendCooldown.set(current - 1);
      }
    }, 1000);
  }

  protected async loginAsDemo(role: 'customer' | 'farmer' | 'admin'): Promise<void> {
    if (!this.debugMode) return;
    this.auth.signInDemo(role);
    await this.router.navigateByUrl(this.postLoginDestination());
  }
}
