import { registerRootComponent } from 'expo';

// Android can start the app only to deliver locations, so the task is defined first.
import './src/recording/locationTask';
import App from './App';

registerRootComponent(App);
