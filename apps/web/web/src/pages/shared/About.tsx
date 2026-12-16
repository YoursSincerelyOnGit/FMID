import { Link } from 'react-router-dom';
import { Brand } from '../../components/Brand';

const HELP = [
  'Technology led qualifications and experience',
  'Skills Development driving digital, technical expertise',
  'Bespoke scarce skills training and development',
  'Socio-Economic Skills Impact Projects',
  'Matched skills supply and demand',
  'Youth empowerment and job creation',
];

/** Public page (no sign-in needed): reached from "read more" on the login screen. */
export default function About() {
  return (
    <div className="aboutwrap">
      <article className="aboutcopy">
        <Brand />
        <h1 className="display">What is FMID</h1>
        <p className="lead">Transforming organisations and society by aligning people, education, skills and opportunities in the digital economy.</p>
        <p>The Forvis Mazars Institute of Development is an important initiative towards empowering our youth by providing them useful and relevant work experience, coupled with quality, accredited formal education and training that enables the best chance of finding permanent employment in what has been a difficult job market for the youth of South Africa, particularly in the more complex data analytics and emerging technology roles.</p>
        <p>Developing and matching qualified digital talent to business demand within the digital economy is the key purpose and drive for the Institute of Development.</p>
        <h2>Our approach</h2>
        <p>The Forvis Mazars Institute of Development is focused on providing data analytics, emerging technology skills development solutions, educational qualifications, integrated workplace experience and managed learning solutions within the digital economy ecosystem.</p>
        <p>Our team of expert learning designers and facilitators bring years of industry experience and expertise to the learning environment, ensuring that students receive practical, hands-on training that is relevant to real-world applications. Whether you are looking to upskill in data science, cybersecurity, or blockchain technology, the Forvis Mazars Institute of Development provides a dynamic blended learning environment where students can thrive and excel.</p>
        <h2>How we can help</h2>
        <ul>{HELP.map((h) => <li key={h}>{h}</li>)}</ul>
        <h2>What we offer</h2>
        <p><b>Digital economy skills pathways including:</b> Data and Business Analytics, Artificial Intelligence Cybersecurity, Software Development, Digital Content Development, Cloud Computing, The Internet of Things and IT Support.</p>
        <p><b>Tailored training:</b> Bespoke programs designed to meet your business needs and innovatively develop your digital talent pipeline across skills levels.</p>
      </article>
      <aside className="aboutphoto">
        <div className="slantbox"><img src="/brand/about-hero.jpg" alt="" /></div>
        <span className="supergraphic" aria-hidden="true" />
        <Link to="/login" viewTransition className="loginlink">Login</Link>
      </aside>
    </div>
  );
}
