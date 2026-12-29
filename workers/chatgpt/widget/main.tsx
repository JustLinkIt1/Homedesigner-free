import { createRoot } from 'react-dom/client';
import './sandbox';
import '../../../src/index.css';
import './sheet.css';
import { connect } from './host';
import Window from './Window';

connect();
createRoot(document.getElementById('root')!).render(<Window />);
