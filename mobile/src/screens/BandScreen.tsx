import { useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, RefreshControl, ScrollView, Text } from 'react-native';

import { BandDay } from '../bands/BandDay';
import type { Brand } from '../bands/brands';
import { Brands, BandSetup, InstallHealthConnect } from '../bands/ConnectBand';
import { useBand } from '../bands/useBand';
import { Button, ErrorText, styles } from '../components/ui';
import { colors } from '../theme';

type Page = 'day' | 'brands' | Brand;

/** Data from the user's fitness bands, and how to connect one. */
export function BandScreen({ onClose }: { onClose: () => void }) {
  const band = useBand();
  const [page, setPage] = useState<Page>('day');
  const { availability, data, error, isLoading } = band;
  const hasData = data !== null && data.sources.length > 0;
  // Without data there is no day to show, so the brands come first.
  const shown = page === 'day' && !hasData ? 'brands' : page;

  const goBack = () => {
    if (typeof shown === 'object') setPage('brands');
    else if (shown === 'brands' && hasData) setPage('day');
    else onClose();
  };
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      goBack();
      return true;
    });
    return () => back.remove();
  });

  const title =
    typeof shown === 'object'
      ? `Connect ${shown.name}`
      : shown === 'day'
        ? 'Your day'
        : 'Connect your band';
  return (
    <ScrollView
      // Each page starts at its top.
      key={title}
      contentContainerStyle={styles.screen}
      refreshControl={
        <RefreshControl
          refreshing={isLoading && availability !== null}
          onRefresh={() => void band.refresh()}
          colors={[colors.primary]}
        />
      }
    >
      <Text style={styles.title}>{title}</Text>
      <ErrorText>{error}</ErrorText>
      {availability === null && isLoading && <ActivityIndicator color={colors.primary} />}
      {availability === 'unsupported' && (
        <Text style={styles.text}>
          Health Connect does not work on this phone. It needs Android 9 or later.
        </Text>
      )}
      {availability === 'needsInstall' && <InstallHealthConnect />}
      {availability === 'ready' && (
        <>
          {shown === 'day' && data && <BandDay data={data} />}
          {shown === 'day' && (
            <Button kind="secondary" title="Manage bands" onPress={() => setPage('brands')} />
          )}
          {shown === 'brands' && <Brands band={band} onPick={setPage} />}
          {typeof shown === 'object' && <BandSetup brand={shown} band={band} />}
        </>
      )}
      <Button kind="secondary" title="Back" onPress={goBack} />
    </ScrollView>
  );
}
