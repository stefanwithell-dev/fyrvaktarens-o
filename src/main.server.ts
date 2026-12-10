import {
  BootstrapContext,
  bootstrapApplication,
} from '@angular/platform-browser';
import {DuelApp} from './app/duel-app';
import {config} from './app/app.config.server';

const bootstrap = (context: BootstrapContext) =>
  bootstrapApplication(DuelApp, config, context);

export default bootstrap;
