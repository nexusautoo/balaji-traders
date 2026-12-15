import React from 'react';
import { ArrowLeft, ShieldCheck, MapPin, Phone, Mail, LogIn } from 'lucide-react';

interface PrivacyPolicyProps {
  onNavigate: (path: string) => void;
}

export const PrivacyPolicy: React.FC<PrivacyPolicyProps> = ({ onNavigate }) => {
  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate(path);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, '/')}
            className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700 hover:text-blue-600 dark:text-slate-200 dark:hover:text-blue-400 transition"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Home</span>
          </a>

          <a
            href="/login"
            onClick={(e) => handleLinkClick(e, '/login')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white shadow-sm shadow-blue-600/25 hover:bg-blue-500 transition"
          >
            <LogIn className="h-3.5 w-3.5" />
            <span>Portal Login</span>
          </a>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-10 sm:py-14">
        <article className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-10 shadow-sm space-y-8">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-6">
            <div className="inline-flex items-center gap-2 rounded-full bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/60 px-3 py-1 text-xs font-semibold text-blue-700 dark:text-blue-300 mb-4">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Privacy Policy</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Privacy Policy — Balaji Traders
            </h1>
            <p className="mt-2 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Effective Date: January 1, 2026 &bull; Hyderabad, Telangana, India
            </p>
          </div>

          <section className="space-y-3 text-sm sm:text-base leading-relaxed text-slate-700 dark:text-slate-300">
            <p>
              This Privacy Policy describes how <strong>Babita Kanodia, trading as Balaji Traders</strong> collects, uses, and protects contact and business information shared by retail partners, B2B buyers, and customers, including communications sent through the official Meta WhatsApp Business Cloud API.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              1. Information We Collect
            </h2>
            <p className="text-sm sm:text-base leading-relaxed text-slate-700 dark:text-slate-300">
              We collect only the business and contact information voluntarily provided to us by our customers, retail partners, and B2B inquiries, which may include:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-sm sm:text-base text-slate-700 dark:text-slate-300">
              <li>Business name and authorized contact person&apos;s name</li>
              <li>Phone number and WhatsApp-enabled mobile number</li>
              <li>Email address, billing/GST details, and commercial contact details</li>
              <li>Order inquiries, product preferences, and opt-in / opt-out preferences</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              2. How We Use Information
            </h2>
            <p className="text-sm sm:text-base leading-relaxed text-slate-700 dark:text-slate-300">
              We use the information collected strictly for legitimate commercial and customer communication purposes, including:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-sm sm:text-base text-slate-700 dark:text-slate-300">
              <li>Sharing product availability updates, wholesale catalog offers, and seasonal pricing</li>
              <li>Sending order confirmations, dispatch updates, and B2B account notifications</li>
              <li>Delivering opted-in promotional and transactional WhatsApp messages via the official Meta WhatsApp Business Cloud API</li>
              <li>Responding to customer inquiries, wholesale requests, and support messages</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              3. Opt-Out &amp; Unsubscribe Instructions
            </h2>
            <p className="text-sm sm:text-base leading-relaxed text-slate-700 dark:text-slate-300">
              We only send WhatsApp Business updates to customers and partners who have provided their consent or opted in to receive communications from Babita Kanodia, trading as Balaji Traders. You may opt out at any time:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-sm sm:text-base text-slate-700 dark:text-slate-300">
              <li>
                Reply <strong>STOP</strong> directly to any WhatsApp message from us to unsubscribe immediately from future promotional or catalog messages.
              </li>
              <li>
                Send an email to{' '}
                <a
                  href="mailto:balajiinexus@gmail.com"
                  className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                >
                  balajiinexus@gmail.com
                </a>{' '}
                or call{' '}
                <a
                  href="tel:+917569033186"
                  className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                >
                  +91 75690 33186
                </a>{' '}
                to request removal or update your contact preferences.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              4. Data Protection &amp; No Third-Party Selling
            </h2>
            <p className="text-sm sm:text-base leading-relaxed text-slate-700 dark:text-slate-300">
              Babita Kanodia, trading as Balaji Traders implements appropriate administrative and technical safeguards to protect customer contact records from unauthorized access, misuse, or disclosure. We do <strong>not</strong> sell, rent, trade, or distribute customer phone numbers or contact lists to third-party marketers or brokers. Information is shared with service providers (such as Meta Platforms for WhatsApp Cloud API delivery) solely as required to transmit authorized messages.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              5. Data Retention &amp; Deletion Requests
            </h2>
            <p className="text-sm sm:text-base leading-relaxed text-slate-700 dark:text-slate-300">
              We retain customer contact information only for as long as necessary to maintain active business relationships, honor opt-out suppression records, and meet legal or GST compliance obligations. You may request access to, correction of, or deletion of your personal contact details at any time using the contact information below.
            </p>
          </section>

          <section className="space-y-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-5">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              6. Contact Details for Privacy Requests
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              For any questions about this Privacy Policy, opt-out requests, or data deletion inquiries, please contact:
            </p>
            <div className="space-y-2.5 text-sm text-slate-800 dark:text-slate-200">
              <p className="font-bold">Babita Kanodia, trading as Balaji Traders</p>
              <p className="flex items-start gap-2">
                <MapPin className="h-4 w-4 mt-0.5 shrink-0 text-blue-600 dark:text-blue-400" />
                <span>
                  1-3-1026/8&amp;9, Kavadiguda Road, Kavadiguda, Hyderabad, Telangana 500080
                  <br />
                  <span className="font-semibold">GSTIN: 36AGAPK2972M1Z4</span>
                </span>
              </p>
              <p className="flex items-center gap-2">
                <Phone className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                <a href="tel:+917569033186" className="hover:text-blue-600 dark:hover:text-blue-400 hover:underline">
                  +91 75690 33186
                </a>
              </p>
              <p className="flex items-center gap-2">
                <Mail className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                <a href="mailto:balajiinexus@gmail.com" className="hover:text-blue-600 dark:hover:text-blue-400 hover:underline">
                  balajiinexus@gmail.com
                </a>
              </p>
            </div>
          </section>

          <div className="pt-2">
            <a
              href="/"
              onClick={(e) => handleLinkClick(e, '/')}
              className="inline-flex items-center gap-2 text-sm font-semibold text-blue-600 dark:text-blue-400 hover:underline"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Back to Home</span>
            </a>
          </div>
        </article>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <p>&copy; 2026 Babita Kanodia, trading as Balaji Traders, Hyderabad</p>
          <div className="flex items-center gap-5">
            <a
              href="/"
              onClick={(e) => handleLinkClick(e, '/')}
              className="font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition"
            >
              Home
            </a>
            <a
              href="/login"
              onClick={(e) => handleLinkClick(e, '/login')}
              className="font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition"
            >
              Portal Login
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
